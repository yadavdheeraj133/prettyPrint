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

jest.mock('../middleware/upload.middleware.js', () => {
    const multer = require('multer');
    const path = require('path');

    const allowedTypes = ['application/pdf', 'image/jpeg', 'image/png'];

    const memoryUpload = multer({
        storage: multer.memoryStorage(),
        limits: { fileSize: 10 * 1024 * 1024 },
        fileFilter: (req, file, cb) => {
            if (allowedTypes.includes(file.mimetype)) {
                return cb(null, true);
            }

            const err = new Error('Only PDF, JPG and PNG allowed');
            err.status = 400;
            return cb(err);
        }
    });

    return {
        upload: {
            single: (field) => (req, res, next) => {
                memoryUpload.single(field)(req, res, (err) => {
                    if (err) {
                        return next(err);
                    }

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
const { imageToPdf, compressPdf } = require('../utils/fileProcessor');
const { runPageCount } = require('../utils/runPageCount');
const orderModel = require('../model/order.model');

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

const attachPdf = (req) =>
    req.attach('file', Buffer.from('%PDF-1.4 fake pdf content'), {
        filename: 'test.pdf',
        contentType: 'application/pdf'
    });

const mockExistingFile = () => {
    jest.spyOn(fs, 'existsSync').mockReturnValue(true);
    jest.spyOn(fs, 'createReadStream').mockImplementation(() => {
        const stream = new PassThrough();
        process.nextTick(() => stream.end('%PDF-1.4 fake'));
        return stream;
    });
};

const orderRow = (overrides = {}) => ({
    id: 100,
    customer_id: 3,
    shop_id: 10,
    token_number: 1,
    file_url: 'processed.pdf',
    original_name: 'test.pdf',
    pages: 5,
    copies: 3,
    is_color: true,
    is_double_sided: true,
    paper_size: 'A4',
    rate_per_page: 6,
    total_price: 90,
    status: 'received',
    ...overrides
});

const priceListRow = {
    shop_id: 10,
    bw_per_page: '2.00',
    color_per_page: '5.00',
    double_side_extra: '1.00',
    a3_per_page: '8.00',
    is_locked: false
};

const shopRow = {
    id: 10,
    owner_id: 1,
    name: 'Test Shop',
    address: 'Test address',
    latitude: 12.9716,
    longitude: 77.5946,
    is_open: true,
    upi_id: 'test@upi',
    qr_image: null
};

beforeEach(() => {
    pool.query.mockReset();

    removeFile.mockReset();
    removeFile.mockResolvedValue();

    deleteOrderFile.mockReset();
    deleteOrderFile.mockResolvedValue();

    compressPdf.mockReset();
    compressPdf.mockImplementation(async (input, output) => output);

    imageToPdf.mockReset();
    imageToPdf.mockImplementation(async (input, output) => output);

    runPageCount.mockReset();
    runPageCount.mockResolvedValue(5);
});

afterEach(() => {
    jest.restoreAllMocks();
});

describe('POST /api/order', () => {
    test('only customers can create orders', async () => {
        const res = await attachPdf(
            request(app)
                .post('/api/order')
                .set('Cookie', [cookie(1, 'owner')])
        )
            .field('shop_id', '10')
            .field('paper_size', 'A4')
            .field('is_color', 'false')
            .field('is_double_sided', 'false');

        expect(res.status).toBe(403);
    });

    test('missing file returns 400', async () => {
        const res = await request(app)
            .post('/api/order')
            .set('Cookie', [cookie(3, 'customer')])
            .field('shop_id', '10')
            .field('paper_size', 'A4')
            .field('is_color', 'false')
            .field('is_double_sided', 'false');

        expect(res.status).toBe(400);
        expect(res.body.message).toBe('file is required');
    });

    test('wrong file type returns 400', async () => {
        const res = await request(app)
            .post('/api/order')
            .set('Cookie', [cookie(3, 'customer')])
            .attach('file', Buffer.from('plain text'), {
                filename: 'notes.txt',
                contentType: 'text/plain'
            })
            .field('shop_id', '10')
            .field('paper_size', 'A4')
            .field('is_color', 'false')
            .field('is_double_sided', 'false');

        expect(res.status).toBe(400);
        expect(res.body.message).toBe('Only PDF, JPG and PNG allowed');
    });

    test.each([
        ['invalid shop_id', { shop_id: 'abc', copies: '1', paper_size: 'A4' }],
        ['non integer copies', { shop_id: '10', copies: '1.5', paper_size: 'A4' }],
        ['zero copies', { shop_id: '10', copies: '0', paper_size: 'A4' }],
        ['invalid paper_size', { shop_id: '10', copies: '1', paper_size: 'B5' }]
    ])('%s returns 400', async (label, fields) => {
        let req = attachPdf(
            request(app)
                .post('/api/order')
                .set('Cookie', [cookie(3, 'customer')])
                .field('is_color', 'false')
                .field('is_double_sided', 'false')
        );

        for (const [key, value] of Object.entries(fields)) {
            req = req.field(key, value);
        }

        const res = await req;

        expect(res.status).toBe(400);
        expect(removeFile).toHaveBeenCalled();
    });

    test('valid A4 colour double-sided order returns 201 with correct price', async () => {
        let insertParams;

        useDb({
            'from shops where id = $1': { rows: [shopRow] },
            'from price_lists where shop_id': { rows: [priceListRow] },
            'insert into orders': (params) => {
                insertParams = params;
                return { rows: [orderRow()] };
            }
        });

        const res = await attachPdf(
            request(app)
                .post('/api/order')
                .set('Cookie', [cookie(3, 'customer')])
        )
            .field('shop_id', '10')
            .field('paper_size', 'A4')
            .field('is_color', 'true')
            .field('is_double_sided', 'true')
            .field('copies', '3');

        expect(res.status).toBe(201);
        expect(res.body.success).toBe(true);
        expect(res.body.data.id).toBe(100);

        // params: customer_id, shop_id, file_url, original_name, pages,
        // copies, is_color, is_double_sided, paper_size, rate_per_page, total_price
        expect(Number(insertParams[9])).toBe(6);
        expect(Number(insertParams[10])).toBe(90);

        expect(compressPdf).toHaveBeenCalledTimes(1);
        expect(runPageCount).toHaveBeenCalledWith(
            expect.stringContaining('-processed.pdf')
        );
        expect(removeFile).toHaveBeenCalledTimes(1);
    });

    test('valid A3 order uses A3 price and ignores colour price', async () => {
        let insertParams;

        runPageCount.mockResolvedValue(4);

        useDb({
            'from shops where id = $1': { rows: [shopRow] },
            'from price_lists where shop_id': { rows: [priceListRow] },
            'insert into orders': (params) => {
                insertParams = params;
                return {
                    rows: [orderRow({
                        paper_size: 'A3',
                        copies: 2,
                        is_color: true,
                        is_double_sided: false,
                        rate_per_page: 8,
                        total_price: 64
                    })]
                };
            }
        });

        const res = await attachPdf(
            request(app)
                .post('/api/order')
                .set('Cookie', [cookie(3, 'customer')])
        )
            .field('shop_id', '10')
            .field('paper_size', 'A3')
            .field('is_color', 'true')
            .field('is_double_sided', 'false')
            .field('copies', '2');

        expect(res.status).toBe(201);
        expect(Number(insertParams[9])).toBe(8);
        expect(Number(insertParams[10])).toBe(64);
    });

    test('blocked customer is rejected at the blocked shop but allowed at another shop', async () => {
        useDb({
            'from shops where id = $1': { rows: [shopRow] },
            'from shop_blocked_customers': { rows: [{ exists: true }] }
        });

        const blocked = await attachPdf(
            request(app)
                .post('/api/order')
                .set('Cookie', [cookie(3, 'customer')])
        )
            .field('shop_id', '10')
            .field('paper_size', 'A4')
            .field('is_color', 'false')
            .field('is_double_sided', 'false');

        expect(blocked.status).toBe(403);
        expect(blocked.body.message).toBe('This shop is not accepting your orders');
        expect(removeFile).toHaveBeenCalled();

        useDb({
            'from shops where id = $1': {
                rows: [{ ...shopRow, id: 11, name: 'Other Shop' }]
            },
            'from shop_blocked_customers': { rows: [] },
            'from price_lists where shop_id': {
                rows: [{ ...priceListRow, shop_id: 11 }]
            },
            'insert into orders': {
                rows: [orderRow({ shop_id: 11 })]
            }
        });

        const allowed = await attachPdf(
            request(app)
                .post('/api/order')
                .set('Cookie', [cookie(3, 'customer')])
        )
            .field('shop_id', '11')
            .field('paper_size', 'A4')
            .field('is_color', 'false')
            .field('is_double_sided', 'false');

        expect(allowed.status).toBe(201);
    });
});

describe('preview and download responses', () => {
    test('preview sets Content-Type and inline disposition', async () => {
        mockExistingFile();
        useDb({
            'from orders where id = $1': {
                rows: [orderRow({
                    customer_id: 3,
                    file_url: 'file.pdf',
                    original_name: 'my doc.pdf'
                })]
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

    test('owner download sets Content-Type and attachment disposition', async () => {
        mockExistingFile();
        useDb({
            'from orders where id = $1': {
                rows: [orderRow({
                    customer_id: 3,
                    file_url: 'file.pdf',
                    original_name: 'my doc.pdf'
                })]
            },
            'join shops on orders.shop_id': { rows: [{ owner_id: 1 }] }
        });

        const res = await request(app)
            .get('/api/order/100/download')
            .set('Cookie', [cookie(1, 'owner')]);

        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toBe('application/pdf');
        expect(res.headers['content-disposition'])
            .toBe("attachment; filename*=UTF-8''my%20doc.pdf");
    });

    test('preview returns 404 when the file is missing on disk', async () => {
        jest.spyOn(fs, 'existsSync').mockReturnValue(false);
        useDb({
            'from orders where id = $1': {
                rows: [orderRow({
                    customer_id: 3,
                    file_url: 'missing.pdf'
                })]
            },
            'join shops on orders.shop_id': { rows: [] }
        });

        const res = await request(app)
            .get('/api/order/100/preview')
            .set('Cookie', [cookie(3, 'customer')]);

        expect(res.status).toBe(404);
    });
});

describe('file cleanup on status changes', () => {
    test.each([
        {
            name: 'ready',
            currentStatus: 'printing',
            nextStatus: 'ready'
        },
        {
            name: 'cancelled',
            currentStatus: 'received',
            nextStatus: 'cancelled'
        }
    ])('deletes file and clears file_url when status becomes $name', async ({
        currentStatus,
        nextStatus
    }) => {
        let cleared = false;

        useDb({
            'from orders where id = $1': {
                rows: [orderRow({
                    status: currentStatus,
                    file_url: 'stored.pdf'
                })]
            },
            'join shops on orders.shop_id': {
                rows: [{ owner_id: 1 }]
            },
            'update orders set status = $1': {
                rows: [orderRow({
                    status: nextStatus,
                    file_url: 'stored.pdf'
                })]
            },
            'set file_url = null': () => {
                cleared = true;
                return {
                    rows: [orderRow({
                        status: nextStatus,
                        file_url: null
                    })]
                };
            }
        });

        const res = await request(app)
            .patch('/api/order/100/status')
            .set('Cookie', [cookie(1, 'owner')])
            .send({ status: nextStatus });

        expect(res.status).toBe(200);
        expect(deleteOrderFile).toHaveBeenCalledWith('stored.pdf');
        expect(cleared).toBe(true);
    });
});


describe('token assignment concurrency guards', () => {
    test('createOrder inserts an order without a token', async () => {
        const calls = [];
        pool.query.mockImplementation(async (query) => {
            const q = normalize(query);
            calls.push(q);
            if (q.includes('insert into orders')) {
                return { rows: [orderRow({ token_number: null })] };
            }
            return { rows: [] };
        });

        const order = await orderModel.createOrder(
            3, 10, 'file.pdf', 'doc.pdf', 2, 1,
            false, false, 'A4', 2, 4
        );

        expect(calls).toHaveLength(1);
        expect(calls[0]).toContain('insert into orders');
        expect(calls[0]).not.toContain('pg_advisory_xact_lock');
        expect(order.token_number).toBeNull();
    });

    test('assignTokenNumber takes the per-shop/day advisory lock before assigning', async () => {
        const calls = [];
        pool.query.mockImplementation(async (query) => {
            const q = normalize(query);
            calls.push(q);
            if (q.includes('pg_advisory_xact_lock')) return { rows: [{}] };
            if (q.includes('update orders set token_number')) {
                return { rows: [orderRow({ token_number: 2 })] };
            }
            return { rows: [] };
        });

        const order = await orderModel.assignTokenNumber(100, 10);

        expect(calls[0]).toContain('pg_advisory_xact_lock');
        expect(calls[1]).toContain('update orders set token_number');
        expect(order.token_number).toBe(2);
    });
});

describe('owner download integrity', () => {
    test('owner download returns the exact stored file bytes', async () => {
        const bytes = Buffer.from('%PDF-1.4 full original file bytes');
        jest.spyOn(fs, 'existsSync').mockReturnValue(true);
        jest.spyOn(fs, 'createReadStream').mockImplementation(() => {
            const stream = new PassThrough();
            process.nextTick(() => stream.end(bytes));
            return stream;
        });
        useDb({
            'from orders where id = $1': {
                rows: [orderRow({
                    file_url: 'stored.pdf',
                    original_name: 'report.pdf'
                })]
            },
            'join shops on orders.shop_id': { rows: [{ owner_id: 1 }] }
        });

        const binaryParser = (res, cb) => {
            const chunks = [];
            res.on('data', (chunk) => chunks.push(chunk));
            res.on('end', () => cb(null, Buffer.concat(chunks)));
        };

        const res = await request(app)
            .get('/api/order/100/download')
            .set('Cookie', [cookie(1, 'owner')])
            .buffer(true)
            .parse(binaryParser);

        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toBe('application/pdf');
        expect(res.headers['content-disposition'])
            .toBe("attachment; filename*=UTF-8''report.pdf");
        expect(Buffer.compare(res.body, bytes)).toBe(0);
    });

    test('deleted owner file returns a clean 404 message', async () => {
        useDb({
            'from orders where id = $1': {
                rows: [orderRow({ file_url: null })]
            },
            'join shops on orders.shop_id': { rows: [{ owner_id: 1 }] }
        });

        const res = await request(app)
            .get('/api/order/100/download')
            .set('Cookie', [cookie(1, 'owner')]);

        expect(res.status).toBe(404);
        expect(res.body.message).toBe('file no longer available');
    });
});
