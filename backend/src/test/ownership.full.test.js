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
const fs = require('fs');
const { PassThrough } = require('stream');

const app = require('../../app.js');
const { pool } = require('../config/db');
const { redisClient } = require('../config/redis');

const token = (id, role) =>
    jwt.sign({ id, role }, process.env.ACCESS_TOKEN_SECRET, { expiresIn: '15m' });

const cookie = (id, role) => `accessToken=${token(id, role)}`;

const normalize = (query) => query.replace(/\s+/g, ' ').trim().toLowerCase();

const useDb = (overrides = {}) => {
    pool.query.mockImplementation(async (query, params = []) => {
        const q = normalize(query);

        for (const [needle, value] of Object.entries(overrides)) {
            if (q.includes(needle)) {
                return typeof value === 'function' ? value(params, q) : value;
            }
        }

        return { rows: [] };
    });
};

const mockExistingFile = () => {
    jest.spyOn(fs, 'existsSync').mockReturnValue(true);
    jest.spyOn(fs, 'createReadStream').mockImplementation(() => {
        const stream = new PassThrough();
        process.nextTick(() => stream.end('%PDF-1.4 fake'));
        return stream;
    });
};

beforeEach(() => {
    pool.query.mockReset();
    redisClient.get.mockReset();
    redisClient.set.mockReset();
    redisClient.del.mockReset();
    redisClient.get.mockResolvedValue(null);
    redisClient.set.mockResolvedValue('OK');
    redisClient.del.mockResolvedValue(1);
});

afterEach(() => {
    jest.restoreAllMocks();
});

describe('price list ownership', () => {
    test('owner can update own shop price list', async () => {
        useDb({
            'from price_lists where shop_id': {
                rows: [{ shop_id: 10, is_locked: false }]
            },
            'from shops where id = $1 and owner_id': {
                rows: [{ id: 10, owner_id: 1 }]
            },
            'update price_lists set bw_per_page': {
                rows: [{
                    shop_id: 10,
                    bw_per_page: '3.00',
                    color_per_page: '6.00',
                    double_side_extra: '2.00',
                    a3_per_page: '9.00',
                    is_locked: false
                }]
            }
        });

        const res = await request(app)
            .put('/api/priceList/10')
            .set('Cookie', [cookie(1, 'owner')])
            .send({
                bw_per_page: 3,
                color_per_page: 6,
                double_side_extra: 2,
                a3_per_page: 9
            });

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(redisClient.del).toHaveBeenCalledWith('shop:10:pricelist');
    });

    test('another owner cannot update a shop price list', async () => {
        useDb({
            'from price_lists where shop_id': {
                rows: [{ shop_id: 10, is_locked: false }]
            },
            'from shops where id = $1 and owner_id': { rows: [] }
        });

        const res = await request(app)
            .put('/api/priceList/10')
            .set('Cookie', [cookie(2, 'owner')])
            .send({
                bw_per_page: 3,
                color_per_page: 6,
                double_side_extra: 2,
                a3_per_page: 9
            });

        expect(res.status).toBe(403);
    });

    test('owner can lock own shop price list (expected behaviour)', async () => {
        useDb({
            'from price_lists where shop_id': {
                rows: [{ shop_id: 10, is_locked: false }]
            },
            'from shops where id = $1 and owner_id': {
                rows: [{ id: 10, owner_id: 1 }]
            },
            'set is_locked = true': {
                rows: [{ shop_id: 10, is_locked: true }]
            }
        });

        const res = await request(app)
            .patch('/api/priceList/10/lock')
            .set('Cookie', [cookie(1, 'owner')]);

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
    });

    test('another owner cannot lock a shop price list', async () => {
    useDb({
        'from price_lists where shop_id': {
            rows: [{ shop_id: 10, is_locked: false }]
        },
        'from shops where id = $1 and owner_id': { rows: [] }
    });

    const res = await request(app)
        .patch('/api/priceList/10/lock')
        .set('Cookie', [cookie(2, 'owner')]);

    expect(res.status).toBe(403);
});

});

describe('order ownership', () => {
    test('owner can list own shop orders', async () => {
        useDb({
            'from shops where id = $1 and owner_id': {
                rows: [{ id: 10, owner_id: 1 }]
            },
            'from orders where shop_id = $1 and token_number is not null order by': {
                rows: [{ id: 100, shop_id: 10, customer_id: 3, status: 'received' }]
            }
        });

        const res = await request(app)
            .get('/api/order?shop_id=10')
            .set('Cookie', [cookie(1, 'owner')]);

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data).toHaveLength(1);
    });

    test('another owner cannot list a shop orders', async () => {
        useDb({
            'from shops where id = $1 and owner_id': { rows: [] }
        });

        const res = await request(app)
            .get('/api/order?shop_id=10')
            .set('Cookie', [cookie(2, 'owner')]);

        expect(res.status).toBe(403);
    });

    test('owner can change order status for own shop', async () => {
        useDb({
            'from orders where id = $1': {
                rows: [{
                    id: 100,
                    shop_id: 10,
                    customer_id: 3,
                    status: 'received',
                    file_url: 'stored.pdf'
                }]
            },
            'join shops on orders.shop_id': {
                rows: [{ owner_id: 1 }]
            },
            'from payments where order_id': {
                rows: [{ order_id: 100, payment_status: 'paid' }]
            },
            'update orders set status = $1': {
                rows: [{
                    id: 100,
                    shop_id: 10,
                    customer_id: 3,
                    status: 'printing',
                    file_url: 'stored.pdf'
                }]
            }
        });

        const res = await request(app)
            .patch('/api/order/100/status')
            .set('Cookie', [cookie(1, 'owner')])
            .send({ status: 'printing' });

        expect(res.status).toBe(200);
        expect(res.body.data.status).toBe('printing');
    });

    test('another owner cannot change order status', async () => {
        useDb({
            'from orders where id = $1': {
                rows: [{
                    id: 100,
                    shop_id: 10,
                    customer_id: 3,
                    status: 'received',
                    file_url: 'stored.pdf'
                }]
            },
            'join shops on orders.shop_id': { rows: [] }
        });

        const res = await request(app)
            .patch('/api/order/100/status')
            .set('Cookie', [cookie(2, 'owner')])
            .send({ status: 'printing' });

        expect(res.status).toBe(403);
    });

    test('customer can list only their own orders', async () => {
        useDb({
            'from orders where customer_id = $1': {
                rows: [{ id: 100, customer_id: 3 }]
            }
        });

        const res = await request(app)
            .get('/api/order?customer_id=3')
            .set('Cookie', [cookie(3, 'customer')]);

        expect(res.status).toBe(200);
        expect(res.body.data).toHaveLength(1);
    });

    test('customer cannot list another customer orders', async () => {
        const res = await request(app)
            .get('/api/order?customer_id=4')
            .set('Cookie', [cookie(3, 'customer')]);

        expect(res.status).toBe(403);
    });
});

describe('preview and download access control', () => {
    test('order customer can preview the file', async () => {
        mockExistingFile();
        useDb({
            'from orders where id = $1': {
                rows: [{
                    id: 100,
                    shop_id: 10,
                    customer_id: 3,
                    file_url: 'file.pdf',
                    original_name: 'doc.pdf'
                }]
            },
            'join shops on orders.shop_id': { rows: [] }
        });

        const res = await request(app)
            .get('/api/order/100/preview')
            .set('Cookie', [cookie(3, 'customer')]);

        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toBe('application/pdf');
        expect(res.headers['content-disposition']).toBe('inline');
    });

    test('shop owner can preview the file', async () => {
        mockExistingFile();
        useDb({
            'from orders where id = $1': {
                rows: [{
                    id: 100,
                    shop_id: 10,
                    customer_id: 4,
                    file_url: 'file.pdf',
                    original_name: 'doc.pdf'
                }]
            },
            'join shops on orders.shop_id': { rows: [{ owner_id: 1 }] }
        });

        const res = await request(app)
            .get('/api/order/100/preview')
            .set('Cookie', [cookie(1, 'owner')]);

        expect(res.status).toBe(200);
    });

    test('unrelated user cannot preview the file', async () => {
        mockExistingFile();
        useDb({
            'from orders where id = $1': {
                rows: [{
                    id: 100,
                    shop_id: 10,
                    customer_id: 4,
                    file_url: 'file.pdf',
                    original_name: 'doc.pdf'
                }]
            },
            'join shops on orders.shop_id': { rows: [] }
        });

        const res = await request(app)
            .get('/api/order/100/preview')
            .set('Cookie', [cookie(3, 'customer')]);

        expect(res.status).toBe(403);
    });

    test('order customer cannot download the file', async () => {
        mockExistingFile();
        useDb({
            'from orders where id = $1': {
                rows: [{
                    id: 100,
                    shop_id: 10,
                    customer_id: 3,
                    file_url: 'file.pdf',
                    original_name: 'my doc.pdf'
                }]
            },
            'join shops on orders.shop_id': { rows: [] }
        });

        const res = await request(app)
            .get('/api/order/100/download')
            .set('Cookie', [cookie(3, 'customer')]);

        expect(res.status).toBe(403);
    });

    test('shop owner can download the file', async () => {
        mockExistingFile();
        useDb({
            'from orders where id = $1': {
                rows: [{
                    id: 100,
                    shop_id: 10,
                    customer_id: 4,
                    file_url: 'file.pdf',
                    original_name: 'my doc.pdf'
                }]
            },
            'join shops on orders.shop_id': { rows: [{ owner_id: 1 }] }
        });

        const res = await request(app)
            .get('/api/order/100/download')
            .set('Cookie', [cookie(1, 'owner')]);

        expect(res.status).toBe(200);
        expect(res.headers['content-disposition'])
            .toBe("attachment; filename*=UTF-8''my%20doc.pdf");
    });

    test('unrelated user cannot download the file', async () => {
        mockExistingFile();
        useDb({
            'from orders where id = $1': {
                rows: [{
                    id: 100,
                    shop_id: 10,
                    customer_id: 4,
                    file_url: 'file.pdf',
                    original_name: 'doc.pdf'
                }]
            },
            'join shops on orders.shop_id': { rows: [] }
        });

        const res = await request(app)
            .get('/api/order/100/download')
            .set('Cookie', [cookie(3, 'customer')]);

        expect(res.status).toBe(403);
    });

    test('preview returns 404 when the order does not exist', async () => {
        useDb({
            'from orders where id = $1': { rows: [] }
        });

        const res = await request(app)
            .get('/api/order/999/preview')
            .set('Cookie', [cookie(3, 'customer')]);

        expect(res.status).toBe(404);
        expect(res.body.message).toBe('order not found');
    });

    test('preview returns 404 when the order has no file', async () => {
        useDb({
            'from orders where id = $1': {
                rows: [{
                    id: 100,
                    shop_id: 10,
                    customer_id: 3,
                    file_url: null
                }]
            },
            'join shops on orders.shop_id': { rows: [] }
        });

        const res = await request(app)
            .get('/api/order/100/preview')
            .set('Cookie', [cookie(3, 'customer')]);

        expect(res.status).toBe(404);
        expect(res.body.message).toBe('file no longer available');
    });

    test('preview returns 404 when the file is missing on disk', async () => {
        jest.spyOn(fs, 'existsSync').mockReturnValue(false);
        useDb({
            'from orders where id = $1': {
                rows: [{
                    id: 100,
                    shop_id: 10,
                    customer_id: 3,
                    file_url: 'file.pdf',
                    original_name: 'doc.pdf'
                }]
            },
            'join shops on orders.shop_id': { rows: [] }
        });

        const res = await request(app)
            .get('/api/order/100/preview')
            .set('Cookie', [cookie(3, 'customer')]);

        expect(res.status).toBe(404);
        expect(res.body.message).toBe('file not found in server');
    });
});

describe('owner shop setup and public shop safety', () => {
    const shop = (overrides = {}) => ({
        id: 10,
        owner_id: 1,
        name: 'My Shop',
        address: 'Main road',
        latitude: 12.9716,
        longitude: 77.5946,
        is_open: false,
        upi_id: 'myshop@upi',
        qr_image: null,
        ...overrides
    });

    const priceList = {
        shop_id: 10,
        bw_per_page: '2.00',
        color_per_page: '8.00',
        double_side_extra: '0.50',
        a3_per_page: '6.00',
        is_locked: false
    };

    test('GET /api/shops/mine returns only the owner shop with setup status', async () => {
        let shopParams;
        useDb({
            'from shops where owner_id': (params) => {
                shopParams = params;
                return { rows: [shop()] };
            },
            'from price_lists where shop_id': { rows: [priceList] }
        });

        const res = await request(app)
            .get('/api/shops/mine')
            .set('Cookie', [cookie(1, 'owner')]);

        expect(res.status).toBe(200);
        expect(shopParams).toEqual([1]);
        expect(res.body.data.id).toBe(10);
        expect(res.body.data.owner_id).toBeUndefined();
        expect(res.body.data.payment_ready).toBe(true);
        expect(res.body.data.setup.complete).toBe(true);
    });

    test('GET /api/shops/mine is owner-only', async () => {
        const res = await request(app)
            .get('/api/shops/mine')
            .set('Cookie', [cookie(3, 'customer')]);

        expect(res.status).toBe(403);
    });

    test('owner without a shop cannot read or update another shop', async () => {
        useDb({
            'from shops where owner_id': { rows: [] }
        });

        const getRes = await request(app)
            .get('/api/shops/mine')
            .set('Cookie', [cookie(2, 'owner')]);

        const patchRes = await request(app)
            .patch('/api/shops/mine')
            .set('Cookie', [cookie(2, 'owner')])
            .send({ shop_id: 10, name: 'Hijacked' });

        expect(getRes.status).toBe(404);
        expect(patchRes.status).toBe(404);
    });

    test('PATCH /api/shops/mine updates the owner shop and ignores another shop id', async () => {
        let updateParams;
        useDb({
            'from shops where owner_id': { rows: [shop()] },
            'from price_lists where shop_id': { rows: [priceList] },
            'update shops set name = $1': (params) => {
                updateParams = params;
                return {
                    rows: [shop({
                        name: params[0],
                        address: params[1],
                        latitude: params[2],
                        longitude: params[3],
                        is_open: params[4]
                    })]
                };
            }
        });

        const res = await request(app)
            .patch('/api/shops/mine')
            .set('Cookie', [cookie(1, 'owner')])
            .send({ name: 'Renamed Shop', shop_id: 99 });

        expect(res.status).toBe(200);
        expect(updateParams[0]).toBe('Renamed Shop');
        expect(updateParams[5]).toBe(10);
        expect(res.body.data.name).toBe('Renamed Shop');
    });

    test('PATCH /api/shops/mine blocks opening until setup is complete', async () => {
        useDb({
            'from shops where owner_id': {
                rows: [shop({
                    address: '',
                    latitude: null,
                    longitude: null,
                    upi_id: null,
                    qr_image: null
                })]
            },
            'from price_lists where shop_id': { rows: [] }
        });

        const res = await request(app)
            .patch('/api/shops/mine')
            .set('Cookie', [cookie(1, 'owner')])
            .send({ is_open: true });

        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(/complete shop setup before opening/);
    });

    test('PATCH /api/shops/mine validates fields', async () => {
        useDb({
            'from shops where owner_id': { rows: [shop()] },
            'from price_lists where shop_id': { rows: [priceList] }
        });

        const badLat = await request(app)
            .patch('/api/shops/mine')
            .set('Cookie', [cookie(1, 'owner')])
            .send({ latitude: 999 });

        const badName = await request(app)
            .patch('/api/shops/mine')
            .set('Cookie', [cookie(1, 'owner')])
            .send({ name: '   ' });

        const empty = await request(app)
            .patch('/api/shops/mine')
            .set('Cookie', [cookie(1, 'owner')])
            .send({});

        expect(badLat.status).toBe(400);
        expect(badLat.body.message).toMatch(/latitude must be between/);
        expect(badName.status).toBe(400);
        expect(badName.body.message).toMatch(/name must be 1 to 120/);
        expect(empty.status).toBe(400);
        expect(empty.body.message).toBe('provide at least one field to update');
    });

    test('PATCH /api/shops/mine allows opening a complete shop', async () => {
        let updateParams;
        useDb({
            'from shops where owner_id': { rows: [shop()] },
            'from price_lists where shop_id': { rows: [priceList] },
            'update shops set name = $1': (params) => {
                updateParams = params;
                return { rows: [shop({ is_open: true })] };
            }
        });

        const res = await request(app)
            .patch('/api/shops/mine')
            .set('Cookie', [cookie(1, 'owner')])
            .send({ is_open: true });

        expect(res.status).toBe(200);
        expect(updateParams[4]).toBe(true);
        expect(res.body.data.is_open).toBe(true);
    });

    test('nearby returns only open shops with valid coordinates and strips private fields', async () => {
        let nearbyQuery = '';
        pool.query.mockImplementation(async (query) => {
            const q = normalize(query);
            if (q.includes('as nearby')) {
                nearbyQuery = q;
                return {
                    rows: [{
                        id: 10,
                        name: 'Near Shop',
                        address: 'Near road',
                        latitude: 12.9,
                        longitude: 77.5,
                        is_open: true,
                        owner_id: 1,
                        upi_id: 'secret@upi',
                        qr_image: 'secret-qr.png',
                        distance_km: 1.2
                    }]
                };
            }
            return { rows: [] };
        });

        const res = await request(app)
            .get('/api/shops/nearby')
            .query({ lat: 12.9, lng: 77.5, radius: 5 });

        expect(res.status).toBe(200);
        expect(res.body.data).toHaveLength(1);
        expect(res.body.data[0].payment_ready).toBe(true);
        expect(res.body.data[0].address).toBe('Near road');
        expect(res.body.data[0].latitude).toBe(12.9);
        expect(res.body.data[0].longitude).toBe(77.5);
        expect(res.body.data[0].distance_km).toBe(1.2);
        expect(res.body.data[0].directions_url).toBe(
            'https://www.google.com/maps/dir/?api=1&destination=12.9,77.5'
        );
        expect(res.body.data[0].owner_id).toBeUndefined();
        expect(res.body.data[0].upi_id).toBeUndefined();
        expect(res.body.data[0].qr_image).toBeUndefined();
        expect(nearbyQuery).toContain('is_open = true');
        expect(nearbyQuery).toContain('latitude is not null');
        expect(nearbyQuery).toContain('longitude is not null');
    });
});

describe('order transitions, search and pagination', () => {
    const order = (overrides = {}) => ({
        id: 100,
        shop_id: 10,
        customer_id: 3,
        status: 'received',
        file_url: 'stored.pdf',
        token_number: 12,
        ...overrides
    });

    test('order cannot move from received to ready', async () => {
        useDb({
            'from orders where id = $1': { rows: [order()] },
            'join shops on orders.shop_id': { rows: [{ owner_id: 1 }] }
        });

        const res = await request(app)
            .patch('/api/order/100/status')
            .set('Cookie', [cookie(1, 'owner')])
            .send({ status: 'ready' });

        expect(res.status).toBe(409);
        expect(res.body.message).toBe('cannot change status from received to ready');
    });

    test('payment is required before printing starts', async () => {
        useDb({
            'from orders where id = $1': { rows: [order()] },
            'join shops on orders.shop_id': { rows: [{ owner_id: 1 }] },
            'from payments where order_id': { rows: [] }
        });

        const res = await request(app)
            .patch('/api/order/100/status')
            .set('Cookie', [cookie(1, 'owner')])
            .send({ status: 'printing' });

        expect(res.status).toBe(409);
        expect(res.body.message).toBe('payment must be received before printing starts');
    });

    test('order cannot skip from printing to picked_up', async () => {
        useDb({
            'from orders where id = $1': {
                rows: [order({ status: 'printing' })]
            },
            'join shops on orders.shop_id': { rows: [{ owner_id: 1 }] }
        });

        const res = await request(app)
            .patch('/api/order/100/status')
            .set('Cookie', [cookie(1, 'owner')])
            .send({ status: 'picked_up' });

        expect(res.status).toBe(409);
        expect(res.body.message).toBe('cannot change status from printing to picked_up');
    });

    test('pending payment still blocks printing', async () => {
        useDb({
            'from orders where id = $1': { rows: [order()] },
            'join shops on orders.shop_id': { rows: [{ owner_id: 1 }] },
            'from payments where order_id': {
                rows: [{ order_id: 100, payment_status: 'pending' }]
            }
        });

        const res = await request(app)
            .patch('/api/order/100/status')
            .set('Cookie', [cookie(1, 'owner')])
            .send({ status: 'printing' });

        expect(res.status).toBe(409);
        expect(res.body.message).toBe('payment must be received before printing starts');
    });

    test('owner can search orders by token and paginate', async () => {
        let orderQuery = '';
        let orderParams;
        pool.query.mockImplementation(async (query, params = []) => {
            const q = normalize(query);

            if (q.includes('from shops where id = $1 and owner_id')) {
                return { rows: [{ id: 10, owner_id: 1 }] };
            }

            if (q.includes('from orders where shop_id = $1')) {
                orderQuery = q;
                orderParams = params;
                return { rows: [order()] };
            }

            return { rows: [] };
        });

        const res = await request(app)
            .get('/api/order?shop_id=10&search=12&page=2&limit=5')
            .set('Cookie', [cookie(1, 'owner')]);

        expect(res.status).toBe(200);
        expect(res.body.data).toHaveLength(1);
        expect(orderParams).toEqual([10, '%12%', 5, 5]);
        expect(orderQuery).toContain('cast(token_number as text) ilike');
        expect(orderQuery).toContain('limit $3 offset $4');
    });
});
