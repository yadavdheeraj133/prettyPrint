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

const cookie = (id, role) =>
    `accessToken=${jwt.sign({ id, role }, process.env.ACCESS_TOKEN_SECRET, { expiresIn: '15m' })}`;

const normalize = (query) => query.replace(/\s+/g, ' ').trim().toLowerCase();

let queries;

beforeEach(() => {
    queries = [];
    pool.query.mockReset();
    pool.query.mockImplementation(async (query, params = []) => {
        const q = normalize(query);
        queries.push({ query: q, params });
        return { rows: [] };
    });
});

const ownerShop = () => ({
    rows: [{ id: 10, owner_id: 1 }]
});

describe('owner All orders clearing and pagination', () => {
    test('owner can hide only his own shop finished orders', async () => {
        const rows = [
            { id: 100, shop_id: 10, status: 'picked_up' },
            { id: 101, shop_id: 10, status: 'cancelled' }
        ];
        const orderRows = { rows };

        pool.query.mockImplementation(async (query, params = []) => {
            const q = normalize(query);
            queries.push({ query: q, params });

            if (q.includes('from orders where id = any($1::int[])')) return orderRows;
            if (q.includes('select shops.owner_id from orders join shops')) {
                return { rows: [{ owner_id: 1 }] };
            }
            if (q.includes('update orders o set hidden_by_shop = true')
                && q.includes('select count(*) from orders where shop_id = s.id')) {
                return { rows: [{ id: 100 }, { id: 101 }] };
            }
            return { rows: [] };
        });

        const res = await request(app)
            .patch('/api/order/shop/hide')
            .set('Cookie', [cookie(1, 'owner')])
            .send({ order_ids: [100, 101] });

        expect(res.status).toBe(200);
        expect(res.body.data.hidden_count).toBe(2);
        expect(res.body.data.order_ids).toEqual([100, 101]);

        const hide = queries.find((q) => q.query.includes('select count(*) from orders where shop_id = s.id'));
        expect(hide.params).toEqual([1, [100, 101], 2]);
        expect(hide.query).toContain('s.owner_id = $1');
        expect(hide.query).toContain("o.status in ('picked_up', 'cancelled')");
        expect(hide.query).toContain('hidden_by_shop = true');
    });

    test('owner can hide all finished orders of his own shop only', async () => {
        pool.query.mockImplementation(async (query, params = []) => {
            const q = normalize(query);
            queries.push({ query: q, params });
            if (q.includes('update orders o set hidden_by_shop = true')
                && q.includes('from shops s')) {
                return { rows: [{ id: 100 }, { id: 101 }] };
            }
            return { rows: [] };
        });

        const res = await request(app)
            .patch('/api/order/shop/hide-finished')
            .set('Cookie', [cookie(1, 'owner')]);

        expect(res.status).toBe(200);
        expect(res.body.data.hidden_count).toBe(2);

        const hide = queries.find((q) => q.query.includes('from shops s'));
        expect(hide.params).toEqual([1]);
        expect(hide.query).toContain('s.owner_id = $1');
        expect(hide.query).toContain("o.status in ('picked_up', 'cancelled')");
        expect(hide.query).toContain('o.hidden_by_shop = false');
    });

    test('active orders cannot be hidden', async () => {
        let updateCalls = 0;

        pool.query.mockImplementation(async (query, params = []) => {
            const q = normalize(query);
            queries.push({ query: q, params });

            if (q.includes('from orders where id = any($1::int[])')) {
                return { rows: [{ id: 100, shop_id: 10, status: 'received' }] };
            }
            if (q.includes('select shops.owner_id from orders join shops')) {
                return { rows: [{ owner_id: 1 }] };
            }
            if (q.includes('update orders o set hidden_by_shop = true')) {
                updateCalls += 1;
            }
            return { rows: [] };
        });

        const res = await request(app)
            .patch('/api/order/shop/hide')
            .set('Cookie', [cookie(1, 'owner')])
            .send({ order_ids: [100] });

        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(/Only finished orders/i);
        expect(updateCalls).toBe(0);
    });

    test('another shop owner gets 403 and nothing is changed', async () => {
        let updateCalls = 0;

        pool.query.mockImplementation(async (query, params = []) => {
            const q = normalize(query);
            queries.push({ query: q, params });

            if (q.includes('from orders where id = any($1::int[])')) {
                return { rows: [{ id: 100, shop_id: 20, status: 'picked_up' }] };
            }
            if (q.includes('select shops.owner_id from orders join shops')) {
                return { rows: [{ owner_id: 2 }] };
            }
            if (q.includes('update orders o set hidden_by_shop = true')) {
                updateCalls += 1;
            }
            return { rows: [] };
        });

        const res = await request(app)
            .patch('/api/order/shop/hide')
            .set('Cookie', [cookie(1, 'owner')])
            .send({ order_ids: [100] });

        expect(res.status).toBe(403);
        expect(updateCalls).toBe(0);
    });

    test('hidden orders are excluded from owner All orders but still visible to the customer', async () => {
        const allOrders = [
            { id: 100, shop_id: 10, customer_id: 3, token_number: 1, hidden_by_shop: true, hidden_by_customer: false },
            { id: 101, shop_id: 10, customer_id: 3, token_number: 2, hidden_by_shop: false, hidden_by_customer: false }
        ];
        let ownerQuery = '';
        let customerQuery = '';

        pool.query.mockImplementation(async (query, params = []) => {
            const q = normalize(query);
            queries.push({ query: q, params });

            if (q.includes('from shops where id = $1 and owner_id')) return ownerShop();
            if (q.includes('from orders where shop_id = $1')) {
                ownerQuery = q;
                return { rows: allOrders.filter((o) => !q.includes('hidden_by_shop = false') || !o.hidden_by_shop) };
            }
            if (q.includes('from orders where customer_id = $1 and hidden_by_customer = false order by')) {
                customerQuery = q;
                return { rows: allOrders.filter((o) => !o.hidden_by_customer) };
            }
            return { rows: [] };
        });

        const ownerRes = await request(app)
            .get('/api/order?shop_id=10')
            .set('Cookie', [cookie(1, 'owner')]);

        const customerRes = await request(app)
            .get('/api/order?customer_id=3')
            .set('Cookie', [cookie(3, 'customer')]);

        expect(ownerRes.status).toBe(200);
        expect(ownerRes.body.data.map((o) => o.id)).toEqual([101]);
        expect(ownerQuery).toContain('hidden_by_shop = false');

        expect(customerRes.status).toBe(200);
        expect(customerRes.body.data.map((o) => o.id)).toEqual([100, 101]);
        expect(customerQuery).not.toContain('hidden_by_shop');
    });

    test('summary totals ignore hidden_by_shop', async () => {
        let summaryQuery = '';

        pool.query.mockImplementation(async (query, params = []) => {
            const q = normalize(query);
            queries.push({ query: q, params });

            if (q.includes('from shops where id = $1 and owner_id')) return ownerShop();
            if (q.includes('with confirmed as')) {
                summaryQuery = q;
                return {
                    rows: [{
                        orders_today: '12',
                        earnings_today: '600.00',
                        unpaid_orders: '2',
                        confirmed_payments: '9',
                        confirmed_amount: '600.00'
                    }]
                };
            }
            return { rows: [] };
        });

        const res = await request(app)
            .get('/api/order/summary?shop_id=10')
            .set('Cookie', [cookie(1, 'owner')]);

        expect(res.status).toBe(200);
        expect(res.body.data).toEqual({
            orders_today: 12,
            earnings_today: 600,
            unpaid_orders: 2,
            confirmed_payments: 9,
            confirmed_amount: 600
        });
        expect(summaryQuery).not.toContain('hidden_by_shop');
    });

    test('pagination returns the right pages and skips hidden orders', async () => {
        const allOrders = [
            { id: 110, shop_id: 10, token_number: 11, hidden_by_shop: false },
            { id: 109, shop_id: 10, token_number: 10, hidden_by_shop: true },
            { id: 108, shop_id: 10, token_number: 9, hidden_by_shop: false },
            { id: 107, shop_id: 10, token_number: 8, hidden_by_shop: false },
            { id: 106, shop_id: 10, token_number: 7, hidden_by_shop: true },
            { id: 105, shop_id: 10, token_number: 6, hidden_by_shop: false }
        ];
        let listQuery = '';
        let countQuery = '';

        pool.query.mockImplementation(async (query, params = []) => {
            const q = normalize(query);
            queries.push({ query: q, params });

            if (q.includes('from shops where id = $1 and owner_id')) return ownerShop();
            if (q.includes('select count(*)::int as total')) {
                countQuery = q;
                return { rows: [{ total: allOrders.filter((o) => !o.hidden_by_shop).length }] };
            }
            if (q.includes('from orders where shop_id = $1')) {
                listQuery = q;
                const visible = allOrders.filter((o) => !o.hidden_by_shop);
                const limit = params[params.length - 2];
                const offset = params[params.length - 1];
                return { rows: visible.slice(offset, offset + limit) };
            }
            return { rows: [] };
        });

        const first = await request(app)
            .get('/api/order?shop_id=10&page=1&limit=2&with_total=true')
            .set('Cookie', [cookie(1, 'owner')]);

        const second = await request(app)
            .get('/api/order?shop_id=10&page=2&limit=2&with_total=true')
            .set('Cookie', [cookie(1, 'owner')]);

        expect(first.status).toBe(200);
        expect(first.body.data.orders.map((o) => o.id)).toEqual([110, 108]);
        expect(first.body.data.total).toBe(4);

        expect(second.status).toBe(200);
        expect(second.body.data.orders.map((o) => o.id)).toEqual([107, 105]);
        expect(second.body.data.total).toBe(4);

        expect(listQuery).toContain('hidden_by_shop = false');
        expect(listQuery).toContain('limit $2 offset $3');
        expect(countQuery).toContain('hidden_by_shop = false');
    });
});
