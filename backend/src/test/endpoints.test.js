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
const bcrypt = require('bcrypt');

const app = require('../../app.js');
const { pool } = require('../config/db');
const { redisClient } = require('../config/redis');

const ACCESS_SECRET = process.env.ACCESS_TOKEN_SECRET;
const REFRESH_SECRET = process.env.REFRESH_TOKEN_SECRET;

const accessToken = (id, role) =>
    jwt.sign({ id, role }, ACCESS_SECRET, { expiresIn: '15m' });

const refreshToken = (id, role) =>
    jwt.sign({ id, role }, REFRESH_SECRET, { expiresIn: '7d' });

const cookie = (id, role) => `accessToken=${accessToken(id, role)}`;

const normalize = (query) => query.replace(/\s+/g, ' ').trim().toLowerCase();

let passwordHash;

const useDb = (overrides = {}) => {
    pool.query.mockImplementation(async (query, params = []) => {
        const q = normalize(query);

        for (const [needle, value] of Object.entries(overrides)) {
            if (q.includes(needle)) {
                return typeof value === 'function' ? value(params, q) : value;
            }
        }

        if (q === 'select 1') {
            return { rows: [{}] };
        }

        return { rows: [] };
    });
};

beforeAll(async () => {
    passwordHash = await bcrypt.hash('Password1', 4);
});

beforeEach(() => {
    pool.query.mockReset();

    redisClient.get.mockReset();
    redisClient.set.mockReset();
    redisClient.del.mockReset();
    redisClient.ping.mockReset();

    redisClient.get.mockResolvedValue(null);
    redisClient.set.mockResolvedValue('OK');
    redisClient.del.mockResolvedValue(1);
    redisClient.ping.mockResolvedValue('PONG');
});

afterEach(() => {
    delete pool.connect;
});

describe('GET /api/health', () => {
    test('reports up when database and redis respond', async () => {
        useDb();

        const res = await request(app).get('/api/health');

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.status).toBe('ok');
        expect(res.body.data.prettyprint).toBe('up');
        expect(res.body.data.redis).toBe('up');
    });

    test('reports down when dependencies fail', async () => {
        pool.query.mockRejectedValue(new Error('db down'));
        redisClient.ping.mockRejectedValue(new Error('redis down'));

        const res = await request(app).get('/api/health');

        expect(res.status).toBe(200);
        expect(res.body.data.prettyprint).toBe('down');
        expect(res.body.data.redis).toBe('down');
    });
});

describe('/api/auth', () => {
    test('signup success returns 201', async () => {
        useDb({
            'insert into users': {
                rows: [{
                    id: 7,
                    email: 'new@example.com',
                    name: 'New User',
                    role: 'customer'
                }]
            }
        });

        const res = await request(app)
            .post('/api/auth')
            .send({
                name: 'New User',
                email: 'new@example.com',
                password: 'Password1'
            });

        expect(res.status).toBe(201);
        expect(res.body.success).toBe(true);
        expect(res.body.data.email).toBe('new@example.com');
    });

    test('signup rejects invalid email', async () => {
        const res = await request(app)
            .post('/api/auth')
            .send({
                name: 'New User',
                email: 'not-an-email',
                password: 'Password1'
            });

        expect(res.status).toBe(400);
    });

    test('signup duplicate email returns 409', async () => {
        useDb({
            'insert into users': () => {
                const err = new Error('duplicate key');
                err.code = '23505';
                throw err;
            }
        });

        const res = await request(app)
            .post('/api/auth')
            .send({
                name: 'New User',
                email: 'new@example.com',
                password: 'Password1'
            });

        expect(res.status).toBe(409);
    });

    test('owner signup creates shop and default price list in a transaction', async () => {
        const calls = [];
        let userParams;
        let shopParams;
        let priceParams;
        const client = {
            query: jest.fn(async (query, params = []) => {
                const q = normalize(query);
                calls.push(q);

                if (q === 'begin' || q === 'commit' || q === 'rollback') {
                    return { rows: [] };
                }

                if (q.includes('insert into users')) {
                    userParams = params;
                    return {
                        rows: [{
                            id: 7,
                            email: 'owner@example.com',
                            name: 'Owner Name',
                            role: 'owner'
                        }]
                    };
                }

                if (q.includes('insert into shops')) {
                    shopParams = params;
                    return { rows: [{ id: 10, owner_id: 7, name: 'Owner Name' }] };
                }

                if (q.includes('insert into price_lists')) {
                    priceParams = params;
                    return { rows: [{ shop_id: 10 }] };
                }

                return { rows: [] };
            }),
            release: jest.fn()
        };
        pool.connect = jest.fn().mockResolvedValue(client);

        const res = await request(app)
            .post('/api/auth')
            .set('X-Forwarded-For', '203.0.113.1')
            .send({
                name: 'Owner Name',
                email: 'owner@example.com',
                password: 'Password1',
                role: 'owner'
            });

        expect(res.status).toBe(201);
        expect(userParams[3]).toBe('owner');
        expect(shopParams).toEqual([7, 'Owner Name']);
        expect(priceParams.slice(0, 5)).toEqual([10, 2, 8, 0.5, 6]);
        expect(calls[0]).toBe('begin');
        expect(calls).toContain('commit');
        expect(client.release).toHaveBeenCalledTimes(1);
    });

    test('owner signup rolls back when shop creation fails', async () => {
        const calls = [];
        const client = {
            query: jest.fn(async (query) => {
                const q = normalize(query);
                calls.push(q);

                if (q === 'begin' || q === 'rollback' || q === 'commit') {
                    return { rows: [] };
                }

                if (q.includes('insert into users')) {
                    return {
                        rows: [{
                            id: 7,
                            email: 'owner@example.com',
                            name: 'Owner Name',
                            role: 'owner'
                        }]
                    };
                }

                if (q.includes('insert into shops')) {
                    throw new Error('shop insert failed');
                }

                return { rows: [] };
            }),
            release: jest.fn()
        };
        pool.connect = jest.fn().mockResolvedValue(client);

        const res = await request(app)
            .post('/api/auth')
            .set('X-Forwarded-For', '203.0.113.2')
            .send({
                name: 'Owner Name',
                email: 'owner@example.com',
                password: 'Password1',
                role: 'owner'
            });

        expect(res.status).toBe(500);
        expect(calls).toContain('rollback');
        expect(calls).not.toContain('commit');
        expect(client.release).toHaveBeenCalledTimes(1);
    });

    test('admin role is ignored and becomes customer', async () => {
        const calls = [];
        let userParams;
        pool.query.mockImplementation(async (query, params = []) => {
            const q = normalize(query);
            calls.push(q);

            if (q.includes('insert into users')) {
                userParams = params;
                return {
                    rows: [{
                        id: 8,
                        email: 'admin@example.com',
                        name: 'Admin User',
                        role: 'customer'
                    }]
                };
            }

            return { rows: [] };
        });

        const res = await request(app)
            .post('/api/auth')
            .set('X-Forwarded-For', '203.0.113.3')
            .send({
                name: 'Admin User',
                email: 'admin@example.com',
                password: 'Password1',
                role: 'admin'
            });

        expect(res.status).toBe(201);
        expect(userParams[3]).toBe('customer');
        expect(res.body.data.role).toBe('customer');
        expect(calls.some((q) => q.includes('insert into shops'))).toBe(false);
        expect(calls.some((q) => q.includes('insert into price_lists'))).toBe(false);
    });

    test('login success sets access and refresh cookies', async () => {
        useDb({
            'from users where email': {
                rows: [{
                    id: 7,
                    name: 'New User',
                    email: 'new@example.com',
                    password_hash: passwordHash,
                    role: 'customer'
                }]
            },
            'insert into refresh_tokens': {
                rows: [{ id: 1 }]
            }
        });

        const res = await request(app)
            .post('/api/auth/login')
            .send({
                email: 'new@example.com',
                password: 'Password1'
            });

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);

        const cookies = res.headers['set-cookie'] || [];
        expect(cookies.some((c) => c.startsWith('accessToken='))).toBe(true);
        expect(cookies.some((c) => c.startsWith('refreshToken='))).toBe(true);
    });

    test('login with wrong password returns 401', async () => {
        useDb({
            'from users where email': {
                rows: [{
                    id: 7,
                    name: 'New User',
                    email: 'new@example.com',
                    password_hash: passwordHash,
                    role: 'customer'
                }]
            }
        });

        const res = await request(app)
            .post('/api/auth/login')
            .send({
                email: 'new@example.com',
                password: 'Wrongpass1'
            });

        expect(res.status).toBe(401);
    });

    test('me returns authenticated user', async () => {
        const res = await request(app)
            .get('/api/auth/me')
            .set('Cookie', [cookie(7, 'customer')]);

        expect(res.status).toBe(200);
        expect(res.body.data).toEqual({ id: 7, role: 'customer' });
    });

    test('me rejects unauthenticated requests', async () => {
        const res = await request(app).get('/api/auth/me');
        expect(res.status).toBe(401);
    });

    test('logout revokes refresh token and clears cookies', async () => {
        useDb({
            'update refresh_tokens': { rows: [{ id: 1 }] }
        });

        const res = await request(app)
            .post('/api/auth/logout')
            .set('Cookie', [
                cookie(7, 'customer'),
                `refreshToken=${refreshToken(7, 'customer')}`
            ]);

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);

        const cookies = res.headers['set-cookie'] || [];
        expect(cookies.some((c) => c.startsWith('accessToken=;'))).toBe(true);
        expect(cookies.some((c) => c.startsWith('refreshToken=;'))).toBe(true);
    });

    test('logout requires access token', async () => {
        const res = await request(app).post('/api/auth/logout');
        expect(res.status).toBe(401);
    });

    test('refresh rotates tokens', async () => {
        useDb({
            'from refresh_tokens where token_hash': {
                rows: [{
                    id: 1,
                    user_id: 7,
                    expires_at: new Date(Date.now() + 60 * 60 * 1000),
                    revoked_at: null
                }]
            },
            'update refresh_tokens': { rows: [{ id: 1 }] },
            'insert into refresh_tokens': { rows: [{ id: 2 }] }
        });

        const res = await request(app)
            .post('/api/auth/refresh')
            .set('Cookie', [`refreshToken=${refreshToken(7, 'customer')}`]);

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);

        const cookies = res.headers['set-cookie'] || [];
        expect(cookies.some((c) => c.startsWith('accessToken='))).toBe(true);
        expect(cookies.some((c) => c.startsWith('refreshToken='))).toBe(true);
    });

    test('refresh without refresh token returns 401', async () => {
        const res = await request(app).post('/api/auth/refresh');
        expect(res.status).toBe(401);
    });

    test('refresh with invalid token returns 401', async () => {
        const res = await request(app)
            .post('/api/auth/refresh')
            .set('Cookie', ['refreshToken=not-a-jwt']);

        expect(res.status).toBe(401);
    });
});

describe('/api/shops', () => {
    test('list shops returns open shops', async () => {
        useDb({
            'from shops where is_open = true': {
                rows: [{ id: 10, name: 'Shop A', is_open: true }]
            }
        });

        const res = await request(app).get('/api/shops');

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data).toHaveLength(1);
    });

    test('nearby shops returns matches', async () => {
        useDb({
            'as nearby': {
                rows: [{ id: 10, distance_km: 1.2 }]
            }
        });

        const res = await request(app)
            .get('/api/shops/nearby')
            .query({ lat: 12.9, lng: 77.5, radius: 5 });

        expect(res.status).toBe(200);
        expect(res.body.data).toHaveLength(1);
    });

    test('nearby shops validates missing coordinates', async () => {
        const res = await request(app)
            .get('/api/shops/nearby')
            .query({ lng: 77.5 });

        expect(res.status).toBe(400);
    });

    test('nearby shops validates coordinate ranges', async () => {
        const res = await request(app)
            .get('/api/shops/nearby')
            .query({ lat: 100, lng: 77.5 });

        expect(res.status).toBe(400);
    });

    test('nearby shops validates radius', async () => {
        const res = await request(app)
            .get('/api/shops/nearby')
            .query({ lat: 12.9, lng: 77.5, radius: 0 });

        expect(res.status).toBe(400);
    });

    test('admin can create a shop', async () => {
        useDb({
            'insert into shops': {
                rows: [{
                    id: 11,
                    owner_id: 1,
                    name: 'New Shop',
                    address: 'Some address',
                    latitude: '12.900000',
                    longitude: '77.500000'
                }]
            }
        });

        const res = await request(app)
            .post('/api/shops')
            .set('Cookie', [cookie(1, 'admin')])
            .send({
                name: 'New Shop',
                address: 'Some address',
                latitude: 12.9,
                longitude: 77.5
            });

        expect(res.status).toBe(201);
        expect(res.body.success).toBe(true);
    });

    test('non-admin cannot create a shop', async () => {
        const res = await request(app)
            .post('/api/shops')
            .set('Cookie', [cookie(3, 'customer')])
            .send({
                name: 'New Shop',
                address: 'Some address',
                latitude: 12.9,
                longitude: 77.5
            });

        expect(res.status).toBe(403);
    });

    test('create shop validates required fields', async () => {
        const res = await request(app)
            .post('/api/shops')
            .set('Cookie', [cookie(1, 'admin')])
            .send({ name: 'Incomplete' });

        expect(res.status).toBe(400);
    });
});

describe('/api/priceList', () => {
    test('get price list returns cached/missed data', async () => {
        useDb({
            'from price_lists where shop_id': {
                rows: [{
                    shop_id: 10,
                    bw_per_page: '2.00',
                    color_per_page: '5.00',
                    double_side_extra: '1.00',
                    a3_per_page: '8.00',
                    is_locked: false
                }]
            }
        });

        const res = await request(app).get('/api/priceList/10');

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.shop_id).toBe(10);
        expect(redisClient.set).toHaveBeenCalled();
    });

    test('get price list returns 404 when missing', async () => {
        useDb({
            'from price_lists where shop_id': { rows: [] }
        });

        const res = await request(app).get('/api/priceList/10');
        expect(res.status).toBe(404);
    });

    test('owner can create price list for own shop', async () => {
        useDb({
            'from shops where id = $1 and owner_id': {
                rows: [{ id: 10, owner_id: 1 }]
            },
            'insert into price_lists': {
                rows: [{
                    id: 1,
                    shop_id: 10,
                    bw_per_page: '2.00',
                    color_per_page: '5.00',
                    double_side_extra: '1.00',
                    a3_per_page: '8.00',
                    is_locked: false
                }]
            }
        });

        const res = await request(app)
            .post('/api/priceList')
            .set('Cookie', [cookie(1, 'owner')])
            .send({
                shop_id: 10,
                bw_per_page: 2,
                color_per_page: 5,
                double_side_extra: 1,
                a3_per_page: 8
            });

        expect(res.status).toBe(201);
        expect(res.body.success).toBe(true);
    });

    test('non-owner cannot create price list', async () => {
        useDb({
            'from shops where id = $1 and owner_id': { rows: [] }
        });

        const res = await request(app)
            .post('/api/priceList')
            .set('Cookie', [cookie(2, 'owner')])
            .send({
                shop_id: 10,
                bw_per_page: 2,
                color_per_page: 5,
                double_side_extra: 1,
                a3_per_page: 8
            });

        expect(res.status).toBe(403);
    });

    test('owner can update own price list', async () => {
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

    test('locked price list cannot be updated', async () => {
        useDb({
            'from price_lists where shop_id': {
                rows: [{ shop_id: 10, is_locked: true }]
            },
            'from shops where id = $1 and owner_id': {
                rows: [{ id: 10, owner_id: 1 }]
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

        expect(res.status).toBe(403);
        expect(res.body.message).toMatch(/locked/i);
    });

    test('admin owner can lock price list', async () => {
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
        expect(res.body.data.is_locked).toBe(true);
    });

    test('locking an already locked price list returns 409', async () => {
        useDb({
            'from price_lists where shop_id': {
                rows: [{ shop_id: 10, is_locked: true }]
            },
            'from shops where id = $1 and owner_id': {
                rows: [{ id: 10, owner_id: 1 }]
            }
        });

        const res = await request(app)
            .patch('/api/priceList/10/lock')
            .set('Cookie', [cookie(1, 'owner')]);

        expect(res.status).toBe(409);
    });

    test('admin who does not own the shop cannot lock its price list', async () => {
        useDb({
            'from price_lists where shop_id': {
                rows: [{ shop_id: 10, is_locked: false }]
            },
            'from shops where id = $1 and owner_id': { rows: [] }
        });

        const res = await request(app)
            .patch('/api/priceList/10/lock')
            .set('Cookie', [cookie(2, 'admin')]);

        expect(res.status).toBe(403);
    });
});

describe('/api/payment', () => {
    test('order customer can create a payment', async () => {
        useDb({
            'from orders where id = $1': {
                rows: [{
                    id: 100,
                    customer_id: 3,
                    total_price: '50.00'
                }]
            },
            'from payments where order_id': { rows: [] },
            'insert into payments': {
                rows: [{
                    id: 1,
                    order_id: 100,
                    amount: '50.00',
                    payment_method: 'upi',
                    payment_status: 'pending',
                    transaction_id: 'TXN000000001'
                }]
            }
        });

        const res = await request(app)
            .post('/api/payment')
            .set('Cookie', [cookie(3, 'customer')])
            .send({
                order_id: 100,
                payment_method: 'upi',
                transaction_id: 'TXN000000001'
            });

        expect(res.status).toBe(201);
        expect(res.body.success).toBe(true);
        expect(res.body.data.payment_status).toBe('pending');
    });

    test('non-owner cannot create a payment', async () => {
        useDb({
            'from orders where id = $1': {
                rows: [{
                    id: 100,
                    customer_id: 4,
                    total_price: '50.00'
                }]
            }
        });

        const res = await request(app)
            .post('/api/payment')
            .set('Cookie', [cookie(3, 'customer')])
            .send({
                order_id: 100,
                payment_method: 'upi',
                transaction_id: 'txn-1'
            });

        expect(res.status).toBe(403);
    });

    test('invalid payment method returns 400', async () => {
        useDb({
            'from orders where id = $1': {
                rows: [{
                    id: 100,
                    customer_id: 3,
                    total_price: '50.00'
                }]
            },
            'from payments where order_id': { rows: [] }
        });

        const res = await request(app)
            .post('/api/payment')
            .set('Cookie', [cookie(3, 'customer')])
            .send({
                order_id: 100,
                payment_method: 'cash',
                transaction_id: 'TXN000000001'
            });

        expect(res.status).toBe(400);
    });
});

describe('/api/invoice', () => {
    test('invoice can be created when payment is paid', async () => {
        useDb({
            'from orders where id = $1': {
                rows: [{
                    id: 100,
                    customer_id: 3,
                    total_price: '50.00'
                }]
            },
            'from payments where order_id': {
                rows: [{
                    id: 1,
                    order_id: 100,
                    payment_status: 'paid'
                }]
            },
            'from invoices where order_id': { rows: [] },
            'insert into invoices': {
                rows: [{
                    id: 1,
                    order_id: 100,
                    payment_id: 1,
                    invoice_number: 'INV-1',
                    subtotal: '50.00',
                    total_amount: '50.00'
                }]
            }
        });

        const res = await request(app)
            .post('/api/invoice')
            .set('Cookie', [cookie(3, 'customer')])
            .send({ order_id: 100 });

        expect(res.status).toBe(201);
        expect(res.body.success).toBe(true);
    });

    test('invoice is rejected when payment is not paid', async () => {
        useDb({
            'from orders where id = $1': {
                rows: [{
                    id: 100,
                    customer_id: 3,
                    total_price: '50.00'
                }]
            },
            'from payments where order_id': {
                rows: [{
                    id: 1,
                    order_id: 100,
                    payment_status: 'pending'
                }]
            }
        });

        const res = await request(app)
            .post('/api/invoice')
            .set('Cookie', [cookie(3, 'customer')])
            .send({ order_id: 100 });

        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(/not paid/i);
    });

    test('invoice is rejected for non-owner of the order', async () => {
        useDb({
            'from orders where id = $1': {
                rows: [{
                    id: 100,
                    customer_id: 4,
                    total_price: '50.00'
                }]
            }
        });

        const res = await request(app)
            .post('/api/invoice')
            .set('Cookie', [cookie(3, 'customer')])
            .send({ order_id: 100 });

        expect(res.status).toBe(403);
    });
});

describe('/api/payment received invoice', () => {
    test('invoice is not available before payment is confirmed', async () => {
        useDb({
            'from orders where id = $1': {
                rows: [{
                    id: 100,
                    customer_id: 3,
                    shop_id: 10,
                    total_price: '50.00',
                    status: 'received'
                }]
            },
            'join shops on orders.shop_id': { rows: [] },
            'from payments where order_id': {
                rows: [{ id: 1, order_id: 100, payment_status: 'pending' }]
            }
        });

        const res = await request(app)
            .get('/api/invoice/100')
            .set('Cookie', [cookie(3, 'customer')]);

        expect(res.status).toBe(404);
        expect(res.body.message).toMatch(/not available/i);
        expect(
            pool.query.mock.calls.some(([query]) =>
                normalize(query).includes('insert into invoices')
            )
        ).toBe(false);
    });


    test('invoice returns payment method and full transaction ID to the customer', async () => {
        useDb({
            'from orders where id = $1': {
                rows: [{
                    id: 100,
                    customer_id: 3,
                    shop_id: 10,
                    total_price: '50.00',
                    status: 'received'
                }]
            },
            'join shops on orders.shop_id': { rows: [] },
            'from payments where order_id': {
                rows: [{
                    id: 1,
                    order_id: 100,
                    payment_status: 'paid',
                    payment_method: 'upi',
                    transaction_id: 'TXN-FULL-123456789'
                }]
            },
            'from invoices where order_id': {
                rows: [{
                    id: 1,
                    order_id: 100,
                    payment_id: 1,
                    invoice_number: 'INV-1',
                    subtotal: '50.00',
                    total_amount: '50.00'
                }]
            }
        });

        const res = await request(app)
            .get('/api/invoice/100')
            .set('Cookie', [cookie(3, 'customer')]);

        expect(res.status).toBe(200);
        expect(res.body.data.payment_method).toBe('upi');
        expect(res.body.data.transaction_id).toBe('TXN-FULL-123456789');
    });

    test('invoice returns payment method and full transaction ID to the shop owner', async () => {
        useDb({
            'from orders where id = $1': {
                rows: [{
                    id: 100,
                    customer_id: 4,
                    shop_id: 10,
                    total_price: '50.00',
                    status: 'received'
                }]
            },
            'join shops on orders.shop_id': { rows: [{ owner_id: 1 }] },
            'from payments where order_id': {
                rows: [{
                    id: 1,
                    order_id: 100,
                    payment_status: 'paid',
                    payment_method: 'qr',
                    transaction_id: 'QR-FULL-987654321'
                }]
            },
            'from invoices where order_id': {
                rows: [{
                    id: 1,
                    order_id: 100,
                    payment_id: 1,
                    invoice_number: 'INV-1',
                    subtotal: '50.00',
                    total_amount: '50.00'
                }]
            }
        });

        const res = await request(app)
            .get('/api/invoice/100')
            .set('Cookie', [cookie(1, 'owner')]);

        expect(res.status).toBe(200);
        expect(res.body.data.payment_method).toBe('qr');
        expect(res.body.data.transaction_id).toBe('QR-FULL-987654321');
    });

    test('invoice transaction ID is not returned to an unrelated user', async () => {
        useDb({
            'from orders where id = $1': {
                rows: [{
                    id: 100,
                    customer_id: 3,
                    shop_id: 10,
                    total_price: '50.00',
                    status: 'received'
                }]
            },
            'join shops on orders.shop_id': { rows: [] }
        });

        const res = await request(app)
            .get('/api/invoice/100')
            .set('Cookie', [cookie(4, 'customer')]);

        expect(res.status).toBe(403);
        expect(res.body.data).toBeUndefined();
    });

    test('payment received creates the invoice once', async () => {
        let paymentStatus = 'pending';

        useDb({
            'from orders where id = $1': {
                rows: [{
                    id: 100,
                    customer_id: 3,
                    shop_id: 10,
                    total_price: '50.00',
                    status: 'received'
                }]
            },
            'join shops on orders.shop_id': { rows: [{ owner_id: 1 }] },
            'from payments where order_id': () => ({
                rows: [{
                    id: 1,
                    order_id: 100,
                    payment_status: paymentStatus
                }]
            }),
            'update payments': () => {
                paymentStatus = 'paid';
                return {
                    rows: [{
                        id: 1,
                        order_id: 100,
                        payment_status: 'paid'
                    }]
                };
            },
            'from invoices where order_id': { rows: [] },
            'insert into invoices': {
                rows: [{
                    id: 1,
                    order_id: 100,
                    payment_id: 1,
                    invoice_number: 'INV-1',
                    subtotal: '50.00',
                    total_amount: '50.00'
                }]
            }
        });

        const first = await request(app)
            .patch('/api/payment/100/received')
            .set('Cookie', [cookie(1, 'owner')]);

        const second = await request(app)
            .patch('/api/payment/100/received')
            .set('Cookie', [cookie(1, 'owner')]);

        expect(first.status).toBe(200);
        expect(second.status).toBe(409);
        expect(
            pool.query.mock.calls.filter(([query]) =>
                normalize(query).includes('insert into invoices')
            )
        ).toHaveLength(1);
    });
});

describe('/api/order visibility and clearing', () => {
    test('customer can hide their own finished orders', async () => {
        let hideQuery = '';
        let hideParams = [];

        useDb({
            'update orders set hidden_by_customer = true': (params, query) => {
                hideQuery = query;
                hideParams = params;
                return { rows: [{ id: 100 }, { id: 101 }] };
            }
        });

        const res = await request(app)
            .patch('/api/order/hide')
            .set('Cookie', [cookie(3, 'customer')])
            .send({ order_ids: [100, 101, 100] });

        expect(res.status).toBe(200);
        expect(res.body.data.hidden_count).toBe(2);
        expect(hideParams).toEqual([3, [100, 101], 2]);
        expect(hideQuery).toContain("status in ('picked_up', 'cancelled')");
        expect(hideQuery).toContain('hidden_by_customer = true');
    });

    test('active or non-owned orders cannot be hidden', async () => {
        let updateCalls = 0;

        useDb({
            'update orders set hidden_by_customer = true': () => {
                updateCalls += 1;
                return { rows: [] };
            }
        });

        const res = await request(app)
            .patch('/api/order/hide')
            .set('Cookie', [cookie(3, 'customer')])
            .send({ order_ids: [100] });

        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(/Only finished orders belonging to you/i);
        expect(updateCalls).toBe(1);
    });

    test('customer can hide all own finished orders', async () => {
        let hideQuery = '';
        let hideParams = [];

        useDb({
            'update orders set hidden_by_customer = true': (params, query) => {
                hideQuery = query;
                hideParams = params;
                return { rows: [{ id: 100 }, { id: 101 }] };
            }
        });

        const res = await request(app)
            .patch('/api/order/hide-finished')
            .set('Cookie', [cookie(3, 'customer')]);

        expect(res.status).toBe(200);
        expect(res.body.data.hidden_count).toBe(2);
        expect(hideParams).toEqual([3]);
        expect(hideQuery).toContain('hidden_by_customer = false');
        expect(hideQuery).toContain("status in ('picked_up', 'cancelled')");
    });

    test('customer lists exclude hidden orders', async () => {
        let customerQuery = '';

        useDb({
            'from orders where customer_id = $1 and hidden_by_customer = false order by': (params, query) => {
                customerQuery = query;
                return { rows: [{ id: 100, customer_id: 3, hidden_by_customer: false }] };
            }
        });

        const res = await request(app)
            .get('/api/order?customer_id=3')
            .set('Cookie', [cookie(3, 'customer')]);

        expect(res.status).toBe(200);
        expect(res.body.data).toHaveLength(1);
        expect(customerQuery).toContain('hidden_by_customer = false');
    });

    test('owner lists ignore hidden_by_customer', async () => {
        let ownerQuery = '';

        useDb({
            'from shops where id = $1 and owner_id': {
                rows: [{ id: 10, owner_id: 1 }]
            },
            'from orders where shop_id = $1 and token_number is not null order by': (params, query) => {
                ownerQuery = query;
                return {
                    rows: [{ id: 100, shop_id: 10, customer_id: 3, hidden_by_customer: true }]
                };
            }
        });

        const res = await request(app)
            .get('/api/order?shop_id=10')
            .set('Cookie', [cookie(1, 'owner')]);

        expect(res.status).toBe(200);
        expect(res.body.data).toHaveLength(1);
        expect(ownerQuery).not.toContain('hidden_by_customer');
        expect(ownerQuery).toContain('token_number is not null');
    });

    test('invoices stay available for a hidden order', async () => {
        useDb({
            'from orders where id = $1': {
                rows: [{
                    id: 100,
                    customer_id: 3,
                    shop_id: 10,
                    total_price: '50.00',
                    status: 'picked_up',
                    hidden_by_customer: true
                }]
            },
            'join shops on orders.shop_id': { rows: [] },
            'from payments where order_id': {
                rows: [{
                    id: 1,
                    order_id: 100,
                    payment_status: 'paid',
                    payment_method: 'upi',
                    transaction_id: 'TXN-HIDDEN-123'
                }]
            },
            'from invoices where order_id': {
                rows: [{
                    id: 1,
                    order_id: 100,
                    payment_id: 1,
                    invoice_number: 'INV-1',
                    subtotal: '50.00',
                    total_amount: '50.00'
                }]
            }
        });

        const res = await request(app)
            .get('/api/invoice/100')
            .set('Cookie', [cookie(3, 'customer')]);

        expect(res.status).toBe(200);
        expect(res.body.data.invoice_number).toBe('INV-1');
        expect(res.body.data.transaction_id).toBe('TXN-HIDDEN-123');
    });

    test('finished orders are paginated 3 at a time and hidden ones are skipped', async () => {
        const calls = [];

        useDb({
            'from orders where customer_id = $1 and hidden_by_customer = false and status in': (params, query) => {
                calls.push({ query, params });
                if (params[2] === 0) {
                    return {
                        rows: [
                            { id: 106, customer_id: 3, status: 'picked_up' },
                            { id: 105, customer_id: 3, status: 'cancelled' },
                            { id: 104, customer_id: 3, status: 'picked_up' },
                            { id: 103, customer_id: 3, status: 'cancelled' }
                        ]
                    };
                }
                return {
                    rows: [
                        { id: 103, customer_id: 3, status: 'cancelled' },
                        { id: 102, customer_id: 3, status: 'picked_up' }
                    ]
                };
            }
        });

        const first = await request(app)
            .get('/api/order?customer_id=3&group=finished&limit=3&offset=0')
            .set('Cookie', [cookie(3, 'customer')]);

        const second = await request(app)
            .get('/api/order?customer_id=3&group=finished&limit=3&offset=3')
            .set('Cookie', [cookie(3, 'customer')]);

        expect(first.status).toBe(200);
        expect(first.body.data.orders.map((order) => order.id)).toEqual([106, 105, 104]);
        expect(first.body.data.has_more).toBe(true);
        expect(second.status).toBe(200);
        expect(second.body.data.orders.map((order) => order.id)).toEqual([103, 102]);
        expect(second.body.data.has_more).toBe(false);
        expect(calls[0].query).toContain('hidden_by_customer = false');
        expect(calls[0].query).toContain("status in ('picked_up', 'cancelled')");
        expect(calls[0].query).toContain('limit $2 offset $3');
        expect(calls[0].params).toEqual([3, 4, 0]);
        expect(calls[1].params).toEqual([3, 4, 3]);
    });

    test('active orders are always returned without pagination', async () => {
        let activeQuery = '';
        let activeParams = [];

        useDb({
            'from orders where customer_id = $1 and hidden_by_customer = false and status in': (params, query) => {
                activeQuery = query;
                activeParams = params;
                return {
                    rows: [
                        { id: 110, customer_id: 3, status: 'received' },
                        { id: 109, customer_id: 3, status: 'printing' },
                        { id: 108, customer_id: 3, status: 'ready' }
                    ]
                };
            }
        });

        const res = await request(app)
            .get('/api/order?customer_id=3&group=active&limit=1&offset=5')
            .set('Cookie', [cookie(3, 'customer')]);

        expect(res.status).toBe(200);
        expect(res.body.data.orders).toHaveLength(3);
        expect(res.body.data.has_more).toBe(false);
        expect(activeQuery).toContain("status in ('received', 'printing', 'ready')");
        expect(activeQuery).not.toContain('limit');
        expect(activeParams).toEqual([3]);
    });
});
