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

jest.mock('../utils/fileHelpers.js', () => ({
    removeFile: jest.fn(),
    deleteOrderFile: jest.fn()
}));

jest.mock('../utils/fileProcessor.js', () => ({
    imageToPdf: jest.fn(),
    compressPdf: jest.fn()
}));

jest.mock('../utils/runPageCount.js', () => ({
    runPageCount: jest.fn()
}));

jest.mock('../middleware/qrUpload.middleware.js', () => {
    const multer = require('multer');
    const path = require('path');

    const memoryUpload = multer({
        storage: multer.memoryStorage(),
        limits: { fileSize: 2 * 1024 * 1024 },
        fileFilter: (req, file, cb) => {
            if (['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
                return cb(null, true);
            }
            const err = new Error('Only JPG, PNG and WEBP QR images allowed');
            err.status = 400;
            return cb(err);
        }
    });

    return {
        qrUpload: {
            single: (field) => (req, res, next) => {
                memoryUpload.single(field)(req, res, (err) => {
                    if (err) return next(err);
                    if (req.file) {
                        const ext = path.extname(req.file.originalname) || '.png';
                        const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
                        req.file.filename = `${unique}${ext}`;
                        req.file.path = path.join('/tmp', 'prettyprint-test-qr', req.file.filename);
                        req.file.destination = path.join('/tmp', 'prettyprint-test-qr');
                    }
                    return next();
                });
            }
        }
    };
});

jest.mock('../middleware/upload.middleware.js', () => {
    const multer = require('multer');
    const path = require('path');

    const memoryUpload = multer({
        storage: multer.memoryStorage(),
        limits: { fileSize: 10 * 1024 * 1024 }
    });

    return {
        upload: {
            single: (field) => (req, res, next) => {
                memoryUpload.single(field)(req, res, (err) => {
                    if (err) return next(err);
                    if (req.file) {
                        const ext = path.extname(req.file.originalname);
                        const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
                        req.file.filename = `${unique}${ext}`;
                        req.file.path = path.join('/tmp', 'prettyprint-test-uploads', req.file.filename);
                        req.file.destination = path.join('/tmp', 'prettyprint-test-uploads');
                    }
                    return next();
                });
            }
        }
    };
});

const request = require('supertest');
const jwt = require('jsonwebtoken');
const fs = require('fs');
const { PassThrough } = require('stream');

const app = require('../../app.js');
const { pool } = require('../config/db');
const { removeFile, deleteOrderFile } = require('../utils/fileHelpers');
const { cancelStaleUnpaidOrders } = require('../utils/unpaidOrderCleanup');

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

const priceListRow = {
    shop_id: 10,
    bw_per_page: '2.00',
    color_per_page: '5.00',
    double_side_extra: '1.00',
    a3_per_page: '8.00',
    is_locked: false
};

const shopRow = (overrides = {}) => ({
    id: 10,
    owner_id: 1,
    name: 'Shop A',
    address: 'Main road',
    latitude: 12.9716,
    longitude: 77.5946,
    is_open: true,
    upi_id: 'shop@upi',
    qr_image: null,
    ...overrides
});

const orderRow = (overrides = {}) => ({
    id: 100,
    customer_id: 3,
    shop_id: 10,
    token_number: 7,
    total_price: '90.00',
    status: 'received',
    ...overrides
});

const attachPdf = (req) =>
    req.attach('file', Buffer.from('%PDF-1.4 fake'), {
        filename: 'test.pdf',
        contentType: 'application/pdf'
    });

beforeEach(() => {
    pool.query.mockReset();
    removeFile.mockReset();
    removeFile.mockResolvedValue();
    deleteOrderFile.mockReset();
    deleteOrderFile.mockResolvedValue();
});

afterEach(() => {
    jest.restoreAllMocks();
});

describe('owner payment setup', () => {
    test('owner can save a valid UPI ID', async () => {
        let updateParams;
        useDb({
            'from shops where owner_id': { rows: [shopRow({ upi_id: null })] },
            'update shops set upi_id': (params) => {
                updateParams = params;
                return { rows: [shopRow({ upi_id: params[0], qr_image: params[1] })] };
            },
            'from price_lists where shop_id': { rows: [priceListRow] }
        });

        const res = await request(app)
            .put('/api/shops/mine/payment')
            .set('Cookie', [cookie(1, 'owner')])
            .send({ upi_id: 'my.shop@bank' });

        expect(res.status).toBe(200);
        expect(updateParams[0]).toBe('my.shop@bank');
        expect(res.body.data.payment_ready).toBe(true);
        expect(res.body.data.setup.payment).toBe(true);
    });

    test('uppercase UPI ID is trimmed and saved lowercase', async () => {
        let updateParams;
        useDb({
            'from shops where owner_id': { rows: [shopRow({ upi_id: null })] },
            'from shops where lower(upi_id)': { rows: [] },
            'update shops set upi_id': (params) => {
                updateParams = params;
                return { rows: [shopRow({ upi_id: params[0], qr_image: params[1] })] };
            },
            'from price_lists where shop_id': { rows: [priceListRow] }
        });

        const res = await request(app)
            .put('/api/shops/mine/payment')
            .set('Cookie', [cookie(1, 'owner')])
            .send({ upi_id: '  My.Shop@Bank  ' });

        expect(res.status).toBe(200);
        expect(updateParams[0]).toBe('my.shop@bank');
    });

    test.each([
        'a@bank',
        'name@b',
        'name@bank1',
        'name@bank.com',
        'na me@bank',
        'name@ban-k'
    ])('invalid UPI format %s is rejected', async (upi) => {
        useDb({
            'from shops where owner_id': { rows: [shopRow({ upi_id: null })] }
        });

        const res = await request(app)
            .put('/api/shops/mine/payment')
            .set('Cookie', [cookie(1, 'owner')])
            .send({ upi_id: upi });

        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(/name@bank/);
    });

    test('UPI ID used by another shop is rejected', async () => {
        useDb({
            'from shops where owner_id': { rows: [shopRow({ id: 10, upi_id: null })] },
            'from shops where lower(upi_id)': { rows: [{ id: 11, name: 'Other Shop' }] }
        });

        const res = await request(app)
            .put('/api/shops/mine/payment')
            .set('Cookie', [cookie(1, 'owner')])
            .send({ upi_id: 'shared@bank' });

        expect(res.status).toBe(409);
        expect(res.body.message).toBe('This UPI ID is already used by another shop');
    });

    test('owner can re-save their own UPI ID', async () => {
        useDb({
            'from shops where owner_id': {
                rows: [shopRow({ id: 10, upi_id: 'shop@upi' })]
            },
            'from shops where lower(upi_id)': { rows: [] },
            'update shops set upi_id': {
                rows: [shopRow({ id: 10, upi_id: 'shop@upi' })]
            },
            'from price_lists where shop_id': { rows: [priceListRow] }
        });

        const res = await request(app)
            .put('/api/shops/mine/payment')
            .set('Cookie', [cookie(1, 'owner')])
            .send({ upi_id: 'SHOP@UPI' });

        expect(res.status).toBe(200);
        expect(res.body.data.upi_id).toBe('shop@upi');
    });

    test('database unique violation on UPI ID returns duplicate message', async () => {
        useDb({
            'from shops where owner_id': { rows: [shopRow({ upi_id: null })] },
            'from shops where lower(upi_id)': { rows: [] },
            'update shops set upi_id': () => {
                const err = new Error('duplicate key');
                err.code = '23505';
                err.constraint = 'shops_upi_id_lower_unique';
                throw err;
            }
        });

        const res = await request(app)
            .put('/api/shops/mine/payment')
            .set('Cookie', [cookie(1, 'owner')])
            .send({ upi_id: 'race@bank' });

        expect(res.status).toBe(409);
        expect(res.body.message).toBe('This UPI ID is already used by another shop');
    });

    test('invalid UPI ID is rejected', async () => {
        useDb({
            'from shops where owner_id': { rows: [shopRow({ upi_id: null })] }
        });

        const res = await request(app)
            .put('/api/shops/mine/payment')
            .set('Cookie', [cookie(1, 'owner')])
            .send({ upi_id: 'not-a-upi' });

        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(/name@bank/);
    });

    test('customer cannot update payment setup', async () => {
        const res = await request(app)
            .put('/api/shops/mine/payment')
            .set('Cookie', [cookie(3, 'customer')])
            .send({ upi_id: 'shop@upi' });

        expect(res.status).toBe(403);
    });

    test('uploading a new QR replaces the old file', async () => {
        const unlinkSpy = jest.spyOn(fs.promises, 'unlink').mockResolvedValue();
        let updateParams;
        useDb({
            'from shops where owner_id': {
                rows: [shopRow({ qr_image: 'old-qr.png' })]
            },
            'update shops set upi_id': (params) => {
                updateParams = params;
                return { rows: [shopRow({ upi_id: params[0], qr_image: params[1] })] };
            },
            'from price_lists where shop_id': { rows: [priceListRow] }
        });

        const res = await request(app)
            .put('/api/shops/mine/payment')
            .set('Cookie', [cookie(1, 'owner')])
            .attach('qr', Buffer.from('fake png'), {
                filename: 'new-qr.png',
                contentType: 'image/png'
            });

        expect(res.status).toBe(200);
        expect(updateParams[1]).not.toBe('old-qr.png');
        expect(updateParams[1]).toMatch(/\.png$/);
        expect(unlinkSpy).toHaveBeenCalledWith(
            expect.stringContaining('old-qr.png')
        );
    });

    test('non-image QR upload is rejected', async () => {
        const res = await request(app)
            .put('/api/shops/mine/payment')
            .set('Cookie', [cookie(1, 'owner')])
            .attach('qr', Buffer.from('plain'), {
                filename: 'qr.txt',
                contentType: 'text/plain'
            });

        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(/JPG, PNG and WEBP/);
    });

    test('oversized QR upload is rejected', async () => {
        const res = await request(app)
            .put('/api/shops/mine/payment')
            .set('Cookie', [cookie(1, 'owner')])
            .attach('qr', Buffer.alloc(2 * 1024 * 1024 + 1), {
                filename: 'big-qr.png',
                contentType: 'image/png'
            });

        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(/under 2 MB/);
    });
});

describe('private payment info', () => {
    test('customer sees amount, UPI and protected QR URL for unpaid order', async () => {
        useDb({
            'from orders where id = $1': { rows: [orderRow()] },
            'from payments where order_id': { rows: [] },
            'from shops where id = $1': {
                rows: [shopRow({ upi_id: 'shop@upi', qr_image: 'qr.png' })]
            }
        });

        const res = await request(app)
            .get('/api/order/100/payment-info')
            .set('Cookie', [cookie(3, 'customer')]);

        expect(res.status).toBe(200);
        expect(res.body.data.amount).toBe('90.00');
        expect(res.body.data.upi_id).toBe('shop@upi');
        expect(res.body.data.qr_url).toBe('/api/order/100/payment-info/qr');
        expect(res.body.data.upi_link).toBe(
            'upi://pay?pa=shop%40upi&pn=Shop%20A&am=90.00&cu=INR&tn=PrettyPrint%20order%20100'
        );
        expect(res.body.data.shop_address).toBe('Main road');
        expect(res.body.data.shop_latitude).toBe(12.9716);
        expect(res.body.data.shop_longitude).toBe(77.5946);
        expect(res.body.data.directions_url).toBe(
            'https://www.google.com/maps/dir/?api=1&destination=12.9716,77.5946'
        );
        expect(res.body.data.payment_ready).toBe(true);
        expect(res.body.data.owner_id).toBeUndefined();
    });

    test('payment info encodes all UPI link values from the persisted total', async () => {
        useDb({
            'from orders where id = $1': {
                rows: [orderRow({ total_price: '123.5' })]
            },
            'from payments where order_id': { rows: [] },
            'from shops where id = $1': {
                rows: [shopRow({ name: 'A & B Prints', upi_id: 'shop@upi' })]
            }
        });

        const res = await request(app)
            .get('/api/order/100/payment-info')
            .set('Cookie', [cookie(3, 'customer')]);

        expect(res.status).toBe(200);
        expect(res.body.data.upi_link).toBe(
            'upi://pay?pa=shop%40upi&pn=A%20%26%20B%20Prints&am=123.50&cu=INR&tn=PrettyPrint%20order%20100'
        );
    });

    test('payment info falls back to uploaded QR without a UPI link', async () => {
        useDb({
            'from orders where id = $1': { rows: [orderRow({ shop_id: 11 })] },
            'from payments where order_id': { rows: [] },
            'from shops where id = $1': {
                rows: [shopRow({ id: 11, upi_id: null, qr_image: 'qr.png' })]
            }
        });

        const res = await request(app)
            .get('/api/order/100/payment-info')
            .set('Cookie', [cookie(3, 'customer')]);

        expect(res.status).toBe(200);
        expect(res.body.data.upi_id).toBeNull();
        expect(res.body.data.upi_link).toBeNull();
        expect(res.body.data.qr_url).toBe('/api/order/100/payment-info/qr');
        expect(res.body.data.payment_ready).toBe(true);
    });

    test('another customer gets 403', async () => {
        useDb({
            'from orders where id = $1': { rows: [orderRow({ customer_id: 4 })] }
        });

        const res = await request(app)
            .get('/api/order/100/payment-info')
            .set('Cookie', [cookie(3, 'customer')]);

        expect(res.status).toBe(403);
    });

    test('shop owner cannot use the customer payment-info endpoint', async () => {
        useDb({
            'from orders where id = $1': { rows: [orderRow()] }
        });

        const res = await request(app)
            .get('/api/order/100/payment-info')
            .set('Cookie', [cookie(1, 'owner')]);

        expect(res.status).toBe(403);
    });

    test('cancelled order payment info is rejected', async () => {
        useDb({
            'from orders where id = $1': {
                rows: [orderRow({ status: 'cancelled' })]
            }
        });

        const res = await request(app)
            .get('/api/order/100/payment-info')
            .set('Cookie', [cookie(3, 'customer')]);

        expect(res.status).toBe(409);
    });

    test('paid order payment info is rejected', async () => {
        useDb({
            'from orders where id = $1': { rows: [orderRow()] },
            'from payments where order_id': {
                rows: [{ order_id: 100, payment_status: 'paid' }]
            }
        });

        const res = await request(app)
            .get('/api/order/100/payment-info')
            .set('Cookie', [cookie(3, 'customer')]);

        expect(res.status).toBe(409);
    });

    test('QR route streams image for the unpaid order customer', async () => {
        jest.spyOn(fs, 'existsSync').mockReturnValue(true);
        jest.spyOn(fs, 'createReadStream').mockImplementation(() => {
            const stream = new PassThrough();
            process.nextTick(() => stream.end('fake png'));
            return stream;
        });
        useDb({
            'from orders where id = $1': { rows: [orderRow()] },
            'from payments where order_id': { rows: [] },
            'from shops where id = $1': {
                rows: [shopRow({ qr_image: 'qr.png' })]
            }
        });

        const res = await request(app)
            .get('/api/order/100/payment-info/qr')
            .set('Cookie', [cookie(3, 'customer')]);

        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toBe('image/png');
    });

    test('QR route is forbidden for another customer', async () => {
        useDb({
            'from orders where id = $1': {
                rows: [orderRow({ customer_id: 4 })]
            },
            'join shops on orders.shop_id': { rows: [] }
        });

        const res = await request(app)
            .get('/api/order/100/payment-info/qr')
            .set('Cookie', [cookie(3, 'customer')]);

        expect(res.status).toBe(403);
    });

    test('shop owner can stream QR for their order', async () => {
        jest.spyOn(fs, 'existsSync').mockReturnValue(true);
        jest.spyOn(fs, 'createReadStream').mockImplementation(() => {
            const stream = new PassThrough();
            process.nextTick(() => stream.end('fake png'));
            return stream;
        });
        useDb({
            'from orders where id = $1': { rows: [orderRow()] },
            'join shops on orders.shop_id': { rows: [{ owner_id: 1 }] },
            'from shops where id = $1': {
                rows: [shopRow({ qr_image: 'qr.png' })]
            }
        });

        const res = await request(app)
            .get('/api/order/100/payment-info/qr')
            .set('Cookie', [cookie(1, 'owner')]);

        expect(res.status).toBe(200);
    });
});

describe('public shop response and order creation gate', () => {
    test('public shop list exposes payment_ready but not private fields', async () => {
        useDb({
            'from shops where is_open = true': {
                rows: [shopRow({ upi_id: 'shop@upi', qr_image: 'qr.png' })]
            }
        });

        const res = await request(app).get('/api/shops');

        expect(res.status).toBe(200);
        expect(res.body.data[0].payment_ready).toBe(true);
        expect(res.body.data[0].address).toBe('Main road');
        expect(res.body.data[0].latitude).toBe(12.9716);
        expect(res.body.data[0].longitude).toBe(77.5946);
        expect(res.body.data[0].directions_url).toBe(
            'https://www.google.com/maps/dir/?api=1&destination=12.9716,77.5946'
        );
        expect(res.body.data[0].owner_id).toBeUndefined();
        expect(res.body.data[0].upi_id).toBeUndefined();
        expect(res.body.data[0].qr_image).toBeUndefined();
    });

    test('public shop list adds distance when customer location is provided', async () => {
        useDb({
            'from shops where is_open = true': {
                rows: [shopRow({ latitude: 12.9716, longitude: 77.5946 })]
            }
        });

        const res = await request(app)
            .get('/api/shops')
            .query({ lat: 12.9716, lng: 77.5946 });

        expect(res.status).toBe(200);
        expect(res.body.data[0].address).toBe('Main road');
        expect(res.body.data[0].distance_km).toBe(0);
        expect(res.body.data[0].upi_id).toBeUndefined();
    });

    test('order is rejected when the shop is closed', async () => {
        useDb({
            'from shops where id = $1': {
                rows: [shopRow({ is_open: false })]
            }
        });

        const res = await attachPdf(
            request(app)
                .post('/api/order')
                .set('Cookie', [cookie(3, 'customer')])
        )
            .field('shop_id', '10')
            .field('paper_size', 'A4')
            .field('is_color', 'false')
            .field('is_double_sided', 'false');

        expect(res.status).toBe(400);
        expect(res.body.message).toBe('this shop is currently closed');
        expect(removeFile).toHaveBeenCalled();
    });

    test('order is rejected when the shop is not payment ready', async () => {
        useDb({
            'from shops where id = $1': {
                rows: [shopRow({ upi_id: null, qr_image: null })]
            }
        });

        const res = await attachPdf(
            request(app)
                .post('/api/order')
                .set('Cookie', [cookie(3, 'customer')])
        )
            .field('shop_id', '10')
            .field('paper_size', 'A4')
            .field('is_color', 'false')
            .field('is_double_sided', 'false');

        expect(res.status).toBe(400);
        expect(res.body.message).toBe('this shop is not ready for payments yet');
        expect(removeFile).toHaveBeenCalled();
    });
});

describe('unpaid order cleanup', () => {
    test('cancelled stale unpaid order deletes its file', async () => {
        let cancelQuery = '';
        let cleared = false;

        pool.query.mockImplementation(async (query) => {
            const q = normalize(query);

            if (q.includes('update orders o')) {
                cancelQuery = q;
                return {
                    rows: [{
                        id: 100,
                        customer_id: 3,
                        shop_id: 10,
                        file_url: 'stale.pdf'
                    }]
                };
            }

            if (q.includes('update orders set file_url = null')) {
                cleared = true;
                return { rows: [] };
            }

            return { rows: [] };
        });

        const result = await cancelStaleUnpaidOrders();

        expect(result).toHaveLength(1);
        expect(cancelQuery).toContain("interval '30 minutes'");
        expect(cancelQuery).toContain("status in ('received', 'printing')");
        expect(cancelQuery).toContain("payment_status <> 'paid'");
        expect(deleteOrderFile).toHaveBeenCalledWith('stale.pdf');
        expect(cleared).toBe(true);
    });
});
