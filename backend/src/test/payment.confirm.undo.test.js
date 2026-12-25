process.env.ACCESS_TOKEN_SECRET = 'test-access-secret';
process.env.REFRESH_TOKEN_SECRET = 'test-refresh-secret';

jest.mock('../config/db.js', () => ({
    pool: { query: jest.fn() }
}));

jest.mock('../config/redis.js', () => ({
    redisClient: {
        get: jest.fn(),
        set: jest.fn(),
        del: jest.fn(),
        ping: jest.fn()
    }
}));

jest.mock('../config/email.js', () => ({
    sendMail: jest.fn()
}));

const request = require('supertest');
const jwt = require('jsonwebtoken');

const app = require('../../app.js');
const { pool } = require('../config/db');

const token = (id, role) =>
    jwt.sign({ id, role }, process.env.ACCESS_TOKEN_SECRET, { expiresIn: '15m' });

const cookie = (id, role) => `accessToken=${token(id, role)}`;

const normalize = (query) => query.replace(/\s+/g, ' ').trim().toLowerCase();

const orderRow = (overrides = {}) => ({
    id: 100,
    customer_id: 3,
    shop_id: 10,
    token_number: null,
    total_price: '90.00',
    status: 'received',
    ...overrides
});

const paymentRow = (overrides = {}) => ({
    id: 11,
    order_id: 100,
    amount: '90.00',
    payment_method: 'upi',
    payment_status: 'pending',
    transaction_id: 'UPITXN123456',
    updated_at: new Date().toISOString(),
    ...overrides
});

const setupDb = ({
    order = orderRow(),
    payment = paymentRow(),
    invoice = null,
    undoAllowed = true,
    tokenNumber = 5,
    summaryRow = null,
    waitingRows = null,
    auditRows = null
} = {}) => {
    let currentOrder = { ...order };
    let currentPayment = { ...payment };
    let currentInvoice = invoice ? { ...invoice } : null;
    const state = {
        queries: [],
        audits: [],
        invoiceDeleted: 0,
        invoiceInserted: 0
    };

    pool.query.mockImplementation(async (query, params = []) => {
        const q = normalize(query);
        state.queries.push(q);

        if (q.includes('pg_advisory_xact_lock')) return { rows: [{}] };
        if (q.includes('join shops on orders.shop_id')) {
            return { rows: [{ owner_id: 1 }] };
        }
        if (q.includes('from shops where id = $1 and owner_id')) {
            return { rows: [{ id: 10, owner_id: 1 }] };
        }
        if (q.includes('from orders where id = $1 for update')) {
            return { rows: [{ ...currentOrder }] };
        }
        if (q.includes('from orders where id = $1')) {
            return { rows: [{ ...currentOrder }] };
        }
        if (q.includes('from payments where order_id = $1 for update')) {
            return { rows: [{ ...currentPayment, undo_allowed: undoAllowed }] };
        }
        if (q.includes('from payments where order_id')) {
            return { rows: [currentPayment] };
        }
        if (q.includes("update payments set payment_status = 'paid'")) {
            currentPayment = {
                ...currentPayment,
                payment_status: 'paid',
                updated_at: new Date().toISOString()
            };
            return { rows: [currentPayment] };
        }
        if (q.includes("update payments set payment_status = 'pending'")) {
            currentPayment = {
                ...currentPayment,
                payment_status: 'pending',
                updated_at: new Date().toISOString()
            };
            return { rows: [currentPayment] };
        }
        if (q.includes('update orders set token_number = greatest')) {
            currentOrder = { ...currentOrder, token_number: tokenNumber };
            return { rows: [currentOrder] };
        }
        if (q.includes('update orders set token_number = null')) {
            currentOrder = { ...currentOrder, token_number: null };
            return { rows: [currentOrder] };
        }
        if (q.includes('delete from invoices')) {
            state.invoiceDeleted += 1;
            const deleted = currentInvoice ? [currentInvoice] : [];
            currentInvoice = null;
            return { rows: deleted };
        }
        if (q.includes('from invoices where order_id')) {
            return { rows: currentInvoice ? [currentInvoice] : [] };
        }
        if (q.includes('insert into invoices')) {
            state.invoiceInserted += 1;
            currentInvoice = {
                order_id: params[0],
                payment_id: params[1],
                invoice_number: params[2],
                subtotal: params[3],
                total_amount: params[4]
            };
            return { rows: [currentInvoice] };
        }
        if (q.includes('insert into payment_audit')) {
            const row = {
                id: state.audits.length + 1,
                order_id: params[0],
                shop_id: params[1],
                user_id: params[2],
                action: params[3],
                transaction_id: params[4],
                amount: params[5],
                token_number: params[6],
                created_at: new Date().toISOString()
            };
            state.audits.push(row);
            return { rows: [row] };
        }
        if (q.includes('with confirmed as')) {
            return { rows: [summaryRow || {}] };
        }
        if (q.includes('recent_unpaid_orders')) {
            return { rows: waitingRows || [] };
        }
        if (auditRows !== null && q.includes('from payment_audit')) {
            return { rows: auditRows };
        }

        return { rows: [] };
    });

    return state;
};

beforeEach(() => {
    pool.query.mockReset();
});

afterEach(() => {
    jest.restoreAllMocks();
});

describe('owner payment confirmation', () => {
    test('confirm assigns a token, creates invoice and writes confirmed audit', async () => {
        const state = setupDb({
            order: orderRow({ token_number: null }),
            payment: paymentRow({ payment_status: 'pending' }),
            undoAllowed: false
        });

        const res = await request(app)
            .patch('/api/payment/100/received')
            .set('Cookie', [cookie(1, 'owner')]);

        expect(res.status).toBe(200);
        expect(res.body.data.token_number).toBe(5);
        expect(res.body.data.payment_status).toBe('paid');
        expect(state.queries.some((q) => q.includes('update orders set token_number = greatest'))).toBe(true);
        expect(state.invoiceInserted).toBe(1);
        expect(state.audits).toHaveLength(1);
        expect(state.audits[0]).toMatchObject({
            action: 'confirmed',
            order_id: 100,
            shop_id: 10,
            user_id: 1,
            token_number: 5
        });
    });

    test('confirm and undo are forbidden for customers', async () => {
        const state = setupDb();

        const confirm = await request(app)
            .patch('/api/payment/100/received')
            .set('Cookie', [cookie(3, 'customer')]);

        const undo = await request(app)
            .patch('/api/payment/100/undo')
            .set('Cookie', [cookie(3, 'customer')]);

        expect(confirm.status).toBe(403);
        expect(undo.status).toBe(403);
        expect(state.audits).toHaveLength(0);
    });
});

describe('owner payment undo', () => {
    test('undo within 2 minutes clears token, voids invoice and writes undone audit', async () => {
        const state = setupDb({
            order: orderRow({ token_number: 5 }),
            payment: paymentRow({ payment_status: 'paid' }),
            invoice: { order_id: 100, payment_id: 11 },
            undoAllowed: true
        });

        const res = await request(app)
            .patch('/api/payment/100/undo')
            .set('Cookie', [cookie(1, 'owner')]);

        expect(res.status).toBe(200);
        expect(res.body.data.payment_status).toBe('pending');
        expect(res.body.data.token_number).toBeNull();
        expect(state.invoiceDeleted).toBe(1);
        expect(state.queries.some((q) => q.includes('update orders set token_number = null'))).toBe(true);
        expect(state.audits).toHaveLength(1);
        expect(state.audits[0]).toMatchObject({
            action: 'undone',
            order_id: 100,
            shop_id: 10,
            user_id: 1,
            token_number: 5
        });
    });

    test('undo after 2 minutes is rejected and changes nothing', async () => {
        const state = setupDb({
            order: orderRow({ token_number: 5 }),
            payment: paymentRow({ payment_status: 'paid' }),
            invoice: { order_id: 100, payment_id: 11 },
            undoAllowed: false
        });

        const res = await request(app)
            .patch('/api/payment/100/undo')
            .set('Cookie', [cookie(1, 'owner')]);

        expect(res.status).toBe(409);
        expect(res.body.message).toBe('undo window has expired');
        expect(state.invoiceDeleted).toBe(0);
        expect(state.audits).toHaveLength(0);
        expect(state.queries.some((q) => q.includes("update payments set payment_status = 'pending'"))).toBe(false);
    });

    test('undo after printing starts is rejected', async () => {
        const state = setupDb({
            order: orderRow({ token_number: 5, status: 'printing' }),
            payment: paymentRow({ payment_status: 'paid' }),
            invoice: { order_id: 100, payment_id: 11 },
            undoAllowed: true
        });

        const res = await request(app)
            .patch('/api/payment/100/undo')
            .set('Cookie', [cookie(1, 'owner')]);

        expect(res.status).toBe(409);
        expect(res.body.message).toBe('undo is only possible before printing starts');
        expect(state.invoiceDeleted).toBe(0);
        expect(state.audits).toHaveLength(0);
    });
});

describe('daily confirmed summary and waiting warnings', () => {
    test('summary reports confirmed payment count and amount for today', async () => {
        const state = setupDb({
            summaryRow: {
                orders_today: 2,
                earnings_today: '180.00',
                unpaid_orders: 1,
                confirmed_payments: 2,
                confirmed_amount: '180.00'
            }
        });

        const res = await request(app)
            .get('/api/order/summary?shop_id=10')
            .set('Cookie', [cookie(1, 'owner')]);

        expect(res.status).toBe(200);
        expect(res.body.data.confirmed_payments).toBe(2);
        expect(res.body.data.confirmed_amount).toBe(180);
        const summaryQuery = state.queries.find((q) => q.includes('with confirmed as'));
        expect(summaryQuery).toContain("p.payment_status = 'paid'");
        expect(summaryQuery).toContain('asia/kolkata');
    });

    test('waiting list includes pending untokenized orders and flags 2+ recent unpaid', async () => {
        const state = setupDb({
            waitingRows: [
                {
                    id: 100,
                    customer_id: 3,
                    recent_unpaid_orders: '2',
                    customer_blocked: false
                },
                {
                    id: 101,
                    customer_id: 4,
                    recent_unpaid_orders: '1',
                    customer_blocked: true
                }
            ]
        });

        const res = await request(app)
            .get('/api/order/waiting?shop_id=10')
            .set('Cookie', [cookie(1, 'owner')]);

        expect(res.status).toBe(200);
        expect(res.body.data).toHaveLength(2);
        expect(res.body.data[0].recent_unpaid_orders).toBe(2);
        expect(res.body.data[0].has_unpaid_warning).toBe(true);
        expect(res.body.data[1].has_unpaid_warning).toBe(false);
        expect(res.body.data[1].customer_blocked).toBe(true);

        const waitingQuery = state.queries.find((q) => q.includes('recent_unpaid_orders'));
        expect(waitingQuery).toContain('o.token_number is null');
        expect(waitingQuery).toContain("o.status = 'received'");
        expect(waitingQuery).toContain("p.payment_status = 'pending'");
        expect(waitingQuery).toContain("o2.status = 'cancelled'");
        expect(waitingQuery).toContain("interval '30 days'");
    });
});
