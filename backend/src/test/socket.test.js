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

const http = require('http');
const jwt = require('jsonwebtoken');
const { io: ioClient } = require('socket.io-client');

const app = require('../../app.js');
const { pool } = require('../config/db');
const { initializeSocket } = require('../config/socket.js');
const { setOrderEvent, orderEmitter } = require('../events/orderEvents.js');

jest.setTimeout(20000);

const token = (id, role) =>
    jwt.sign({ id, role }, process.env.ACCESS_TOKEN_SECRET, { expiresIn: '15m' });

const normalize = (query) => query.replace(/\s+/g, ' ').trim().toLowerCase();

const SHOPS = [
    { id: 10, owner_id: 1 },
    { id: 20, owner_id: 2 }
];

const QUEUE = [
    { id: 101, shop_id: 10, customer_id: 3, status: 'received' }
];

const installSocketDb = () => {
    pool.query.mockImplementation(async (query, params = []) => {
        const q = normalize(query);

        if (q.includes('from shops where id = $1 and owner_id = $2')) {
            const shopId = Number(params[0]);
            const userId = Number(params[1]);
            const found = SHOPS.some(
                (shop) => shop.id === shopId && shop.owner_id === userId
            );
            return {
                rows: found ? [{ id: shopId, owner_id: userId }] : []
            };
        }

        if (q.includes('from orders where shop_id = $1')) {
            const shopId = Number(params[0]);
            return {
                rows: QUEUE.filter((order) => Number(order.shop_id) === shopId)
            };
        }

        return { rows: [] };
    });
};

let server;
let io;
let port;
let clients = [];

const baseOptions = (accessToken) => {
    const options = {
        reconnection: false,
        forceNew: true,
        transports: ['websocket']
    };

    if (accessToken) {
        options.extraHeaders = { Cookie: `accessToken=${accessToken}` };
    }

    return options;
};

const connectWithToken = (accessToken) => new Promise((resolve, reject) => {
    const socket = ioClient(
        `http://127.0.0.1:${port}`,
        baseOptions(accessToken)
    );

    clients.push(socket);

    const timer = setTimeout(() => {
        socket.close();
        reject(new Error('connect timeout'));
    }, 5000);

    socket.once('connect', () => {
        clearTimeout(timer);
        resolve(socket);
    });

    socket.once('connect_error', (err) => {
        clearTimeout(timer);
        socket.close();
        reject(err);
    });
});

const connectExpectError = (accessToken) => new Promise((resolve, reject) => {
    const socket = ioClient(
        `http://127.0.0.1:${port}`,
        baseOptions(accessToken)
    );

    clients.push(socket);

    const timer = setTimeout(() => {
        socket.close();
        reject(new Error('expected connect_error but timed out'));
    }, 5000);

    socket.once('connect', () => {
        clearTimeout(timer);
        socket.close();
        reject(new Error('unexpected successful connection'));
    });

    socket.once('connect_error', (err) => {
        clearTimeout(timer);
        socket.close();
        resolve(err.message);
    });
});

const waitFor = (socket, event, timeout = 5000) => new Promise((resolve, reject) => {
    const handler = (data) => {
        clearTimeout(timer);
        resolve(data);
    };

    const timer = setTimeout(() => {
        socket.off(event, handler);
        reject(new Error(`timeout waiting for ${event}`));
    }, timeout);

    socket.once(event, handler);
});

const emitAndWait = (socket, emitEvent, payload, responseEvent) => {
    const response = waitFor(socket, responseEvent);
    socket.emit(emitEvent, payload);
    return response;
};

beforeAll(async () => {
    installSocketDb();

    server = http.createServer(app);
    io = initializeSocket(server);
    setOrderEvent(io);

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;
});

const closeClient = (socket) => new Promise((resolve) => {
    if (!socket.connected) {
        socket.close();
        return resolve();
    }

    const timer = setTimeout(() => {
        socket.close();
        resolve();
    }, 500);

    socket.once('disconnect', () => {
        clearTimeout(timer);
        resolve();
    });

    socket.close();
});

afterEach(async () => {
    const toClose = clients;
    clients = [];
    await Promise.all(toClose.map(closeClient));
});

afterAll(async () => {
    const toClose = clients;
    clients = [];
    await Promise.all(toClose.map(closeClient));

    orderEmitter.removeAllListeners();
    io.disconnectSockets(true);

    await new Promise((resolve) => io.close(resolve));

    if (server.listening) {
        await new Promise((resolve) => server.close(resolve));
    }
});

describe('socket authentication', () => {
    test('connection without token is rejected', async () => {
        const message = await connectExpectError(null);
        expect(message).toBe('Access token is missing');
    });

    test('connection with invalid token is rejected', async () => {
        const badToken = jwt.sign(
            { id: 1, role: 'owner' },
            'definitely-the-wrong-secret',
            { expiresIn: '15m' }
        );

        const message = await connectExpectError(badToken);
        expect(message).toBe('Invalid or expired access token');
    });
});

describe('joinShop', () => {
    test('owner can join own shop room', async () => {
        const socket = await connectWithToken(token(1, 'owner'));
        const joined = await emitAndWait(socket, 'joinShop', 10, 'roomJoined');
        expect(joined).toEqual({ room: 'shop_10' });
    });

    test('customer cannot join shop room', async () => {
        const socket = await connectWithToken(token(3, 'customer'));
        const err = await emitAndWait(socket, 'joinShop', 10, 'roomJoinError');
        expect(err.message).toMatch(/Only shop owners/);
    });

    test('owner cannot join a shop they do not own', async () => {
        const socket = await connectWithToken(token(2, 'owner'));
        const err = await emitAndWait(socket, 'joinShop', 10, 'roomJoinError');
        expect(err.message).toMatch(/not authorized/);
    });

    test.each(['abc', 0, -1])('invalid shop ID %p is rejected', async (shopId) => {
        const socket = await connectWithToken(token(1, 'owner'));
        const err = await emitAndWait(socket, 'joinShop', shopId, 'roomJoinError');
        expect(err.message).toBe('Invalid shop ID');
    });
});

describe('joinCustomer', () => {
    test('customer can join their own room', async () => {
        const socket = await connectWithToken(token(3, 'customer'));
        const joined = await emitAndWait(socket, 'joinCustomer', 3, 'roomJoined');
        expect(joined).toEqual({ room: 'customer_3' });
    });

    test('customer cannot join another customer room', async () => {
        const socket = await connectWithToken(token(3, 'customer'));
        const err = await emitAndWait(socket, 'joinCustomer', 4, 'roomJoinError');
        expect(err.message).toMatch(/not authorized/);
    });

    test('non-customer cannot join a customer room', async () => {
        const socket = await connectWithToken(token(1, 'owner'));
        const err = await emitAndWait(socket, 'joinCustomer', 1, 'roomJoinError');
        expect(err.message).toMatch(/not authorized/);
    });

    test('invalid customer ID is rejected', async () => {
        const socket = await connectWithToken(token(3, 'customer'));
        const err = await emitAndWait(socket, 'joinCustomer', 'abc', 'roomJoinError');
        expect(err.message).toMatch(/not authorized/);
    });
});

describe('order event broadcasting', () => {
    test('orderStatusUpdated reaches shop and customer rooms and sends orderReady when ready', async () => {
        const ownerSocket = await connectWithToken(token(1, 'owner'));
        await emitAndWait(ownerSocket, 'joinShop', 10, 'roomJoined');

        const customerSocket = await connectWithToken(token(3, 'customer'));
        await emitAndWait(customerSocket, 'joinCustomer', 3, 'roomJoined');

        const payload = {
            order_id: 101,
            customer_id: 3,
            shop_id: 10,
            status: 'ready'
        };

        const shopStatus = waitFor(ownerSocket, 'orderStatusUpdated');
        const customerStatus = waitFor(customerSocket, 'orderStatusUpdated');
        const customerReady = waitFor(customerSocket, 'orderReady');
        const shopQueue = waitFor(ownerSocket, 'shopQueueUpdated');

        orderEmitter.emit('orderStatusUpdated', payload);

        const [shopData, customerData, readyData, queueData] = await Promise.all([
            shopStatus,
            customerStatus,
            customerReady,
            shopQueue
        ]);

        expect(shopData).toEqual(payload);
        expect(customerData).toEqual(payload);
        expect(readyData).toEqual(payload);
        expect(queueData.shop_id).toBe(10);
        expect(Array.isArray(queueData.orders)).toBe(true);
        expect(queueData.orders.length).toBeGreaterThan(0);
    });

    test('orderReady is not sent for non-ready status and queue still updates', async () => {
        const ownerSocket = await connectWithToken(token(1, 'owner'));
        await emitAndWait(ownerSocket, 'joinShop', 10, 'roomJoined');

        const customerSocket = await connectWithToken(token(3, 'customer'));
        await emitAndWait(customerSocket, 'joinCustomer', 3, 'roomJoined');

        const readySpy = jest.fn();
        customerSocket.on('orderReady', readySpy);

        const payload = {
            order_id: 101,
            customer_id: 3,
            shop_id: 10,
            status: 'printing'
        };

        const shopStatus = waitFor(ownerSocket, 'orderStatusUpdated');
        const customerStatus = waitFor(customerSocket, 'orderStatusUpdated');
        const shopQueue = waitFor(ownerSocket, 'shopQueueUpdated');

        orderEmitter.emit('orderStatusUpdated', payload);

        await Promise.all([shopStatus, customerStatus, shopQueue]);
        await new Promise((resolve) => setTimeout(resolve, 100));

        expect(readySpy).not.toHaveBeenCalled();
    });

    test('orderCreated sends orderCreated and shopQueueUpdated to shop room', async () => {
        const ownerSocket = await connectWithToken(token(1, 'owner'));
        await emitAndWait(ownerSocket, 'joinShop', 10, 'roomJoined');

        const order = {
            id: 202,
            shop_id: 10,
            customer_id: 3,
            status: 'received'
        };

        const created = waitFor(ownerSocket, 'orderCreated');
        const shopQueue = waitFor(ownerSocket, 'shopQueueUpdated');

        orderEmitter.emit('orderCreated', order);

        const [createdData, queueData] = await Promise.all([created, shopQueue]);

        expect(createdData).toEqual(order);
        expect(queueData.shop_id).toBe(10);
        expect(Array.isArray(queueData.orders)).toBe(true);
    });
});
