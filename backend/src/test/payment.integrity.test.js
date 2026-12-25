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
const orderModel = require('../model/order.model');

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

const USED_MESSAGE = 'This transaction ID was already used';

beforeEach(() => {
    pool.query.mockReset();
});

afterEach(() => {
    jest.restoreAllMocks();
});

describe('payment transaction integrity', () => {
    test.each([
        ['same order', 100, 10],
        ['another order', 200, 10],
        ['another shop', 300, 20]
    ])('used transaction ID is rejected for %s and saves no payment or token', async (label, usedOrderId, usedShopId) => {
        const insertedPayments = [];
        const tokenUpdates = [];
        let checkedNormalizedId = null;
        const usedPayment = {
            id: 9,
            order_id: usedOrderId,
            shop_id: usedShopId,
            transaction_id: 'UPITXN123456'
        };

        pool.query.mockImplementation(async (query, params = []) => {
            const q = normalize(query);

            if (q.includes('from orders where id = $1')) {
                return { rows: [orderRow({ shop_id: usedShopId })] };
            }

            if (q.includes("from payments where upper(regexp_replace")) {
                checkedNormalizedId = params[0];
                return { rows: [usedPayment] };
            }

            if (q.includes('insert into payments')) {
                insertedPayments.push(params);
                return { rows: [{ id: 10, order_id: 100 }] };
            }

            if (q.includes('update orders set token_number')) {
                tokenUpdates.push(params);
                return { rows: [orderRow({ token_number: 1 })] };
            }

            return { rows: [] };
        });

        const res = await request(app)
            .post('/api/payment')
            .set('Cookie', [cookie(3, 'customer')])
            .send({
                order_id: 100,
                payment_method: 'upi',
                transaction_id: ' upi txn 123456 '
            });

        expect(res.status).toBe(409);
        expect(res.body.message).toBe(USED_MESSAGE);
        expect(checkedNormalizedId).toBe('UPITXN123456');
        expect(insertedPayments).toHaveLength(0);
        expect(tokenUpdates).toHaveLength(0);
    });

    test('creating a payment leaves the order without a token until the owner confirms', async () => {
        const calls = [];
        pool.query.mockImplementation(async (query) => {
            const q = normalize(query);
            calls.push(q);
            if (q.includes('insert into orders')) {
                return { rows: [orderRow()] };
            }
            return { rows: [] };
        });

        const createdOrder = await orderModel.createOrder(
            3, 10, 'file.pdf', 'doc.pdf', 2, 1,
            false, false, 'A4', 2, 4
        );
        expect(createdOrder.token_number).toBeNull();
        expect(calls[0]).toContain('insert into orders');
        expect(calls[0]).not.toContain('token_number');

        calls.length = 0;
        pool.query.mockImplementation(async (query) => {
            const q = normalize(query);
            calls.push(q);

            if (q.includes('from orders where id = $1')) {
                return { rows: [orderRow()] };
            }
            if (q.includes("from payments where upper(regexp_replace")) {
                return { rows: [] };
            }
            if (q.includes('from payments where order_id')) {
                return { rows: [] };
            }
            if (q.includes('insert into payments')) {
                return {
                    rows: [{
                        id: 11,
                        order_id: 100,
                        amount: '90.00',
                        payment_method: 'upi',
                        payment_status: 'pending',
                        transaction_id: 'UPITXN123456'
                    }]
                };
            }
            if (q.includes('pg_advisory_xact_lock')) {
                return { rows: [{}] };
            }
            if (q.includes('update orders set token_number')) {
                return { rows: [orderRow({ token_number: 5 })] };
            }
            return { rows: [] };
        });

        const res = await request(app)
            .post('/api/payment')
            .set('Cookie', [cookie(3, 'customer')])
            .send({
                order_id: 100,
                payment_method: 'upi',
                transaction_id: 'UPITXN123456'
            });

        expect(res.status).toBe(201);
        expect(res.body.data.token_number).toBeUndefined();

        const tokenIndex = calls.findIndex((q) => q.includes('update orders set token_number'));
        expect(tokenIndex).toBe(-1);
    });

    test('owner does not see unpaid orders without tokens', async () => {
        let ownerQuery = '';

        pool.query.mockImplementation(async (query) => {
            const q = normalize(query);

            if (q.includes('from shops where id = $1 and owner_id')) {
                return { rows: [{ id: 10, owner_id: 1 }] };
            }

            if (q.includes('from orders where shop_id = $1')) {
                ownerQuery = q;
                if (q.includes('token_number is not null')) {
                    return {
                        rows: [orderRow({ id: 101, token_number: 7 })]
                    };
                }
                return {
                    rows: [
                        orderRow({ id: 100, token_number: null }),
                        orderRow({ id: 101, token_number: 7 })
                    ]
                };
            }

            return { rows: [] };
        });

        const res = await request(app)
            .get('/api/order?shop_id=10')
            .set('Cookie', [cookie(1, 'owner')]);

        expect(res.status).toBe(200);
        expect(ownerQuery).toContain('token_number is not null');
        expect(res.body.data.map((order) => order.id)).toEqual([101]);
    });

    test('double submit creates one payment and no token before owner confirmation', async () => {
        let payment = null;
        let tokenUpdates = 0;
        let paymentInserts = 0;
        const order = orderRow();

        pool.query.mockImplementation(async (query, params = []) => {
            const q = normalize(query);

            if (q.includes('from orders where id = $1')) {
                return { rows: [{ ...order }] };
            }

            if (q.includes("from payments where upper(regexp_replace")) {
                return { rows: payment ? [payment] : [] };
            }

            if (q.includes('from payments where order_id')) {
                return { rows: payment ? [payment] : [] };
            }

            if (q.includes('insert into payments')) {
                paymentInserts += 1;
                payment = {
                    id: 12,
                    order_id: params[0],
                    amount: params[1],
                    payment_method: params[2],
                    payment_status: params[3],
                    transaction_id: params[4]
                };
                return { rows: [payment] };
            }

            if (q.includes('pg_advisory_xact_lock')) {
                return { rows: [{}] };
            }

            if (q.includes('update orders set token_number')) {
                tokenUpdates += 1;
                order.token_number = 1;
                return { rows: [{ ...order }] };
            }

            return { rows: [] };
        });

        const payload = {
            order_id: 100,
            payment_method: 'upi',
            transaction_id: 'UPITXN123456'
        };

        const first = await request(app)
            .post('/api/payment')
            .set('Cookie', [cookie(3, 'customer')])
            .send(payload);

        const second = await request(app)
            .post('/api/payment')
            .set('Cookie', [cookie(3, 'customer')])
            .send(payload);

        expect(first.status).toBe(201);
        expect(first.body.data.token_number).toBeUndefined();
        expect(second.status).toBe(409);
        expect(second.body.message).toBe(USED_MESSAGE);
        expect(paymentInserts).toBe(1);
        expect(tokenUpdates).toBe(0);
    });

    test('concurrent token assignments for the same shop receive different tokens', async () => {
        let nextToken = 0;
        let tail = Promise.resolve();
        const releases = new Map();

        const makeDb = () => {
            const db = {
                query: async (query, params = []) => {
                    const q = normalize(query);

                    if (q.includes('pg_advisory_xact_lock')) {
                        const previous = tail;
                        let release;
                        tail = new Promise((resolve) => {
                            release = resolve;
                        });
                        await previous;
                        releases.set(db, release);
                        return { rows: [{}] };
                    }

                    if (q.includes('update orders set token_number')) {
                        const tokenNumber = ++nextToken;
                        const release = releases.get(db);
                        releases.delete(db);
                        if (release) release();
                        return {
                            rows: [{
                                id: params[0],
                                shop_id: params[1],
                                token_number: tokenNumber
                            }]
                        };
                    }

                    return { rows: [] };
                }
            };
            return db;
        };

        const [first, second] = await Promise.all([
            orderModel.assignTokenNumber(101, 10, makeDb()),
            orderModel.assignTokenNumber(102, 10, makeDb())
        ]);

        expect([first.token_number, second.token_number].sort((a, b) => a - b))
            .toEqual([1, 2]);
    });
});
