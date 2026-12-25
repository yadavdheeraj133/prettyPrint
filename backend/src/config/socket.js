
const { Server } = require('socket.io');
const { createAdapter } = require('@socket.io/redis-adapter');
const jwt = require('jsonwebtoken');
const { redisClient } = require('./redis.js');

// Read accessToken from the Socket.IO handshake cookie
const getAccessToken = (socket) => {
    const cookieHeader = socket.handshake.headers.cookie;

    if (!cookieHeader) {
        return null;
    }

    const cookies = cookieHeader.split(';');

    const accessCookie = cookies.find((cookie) =>
        cookie.trim().startsWith('accessToken=')
    );

    if (!accessCookie) {
        return null;
    }

    return decodeURIComponent(
        accessCookie.trim().substring('accessToken='.length)
    );
};

const initializeSocket = (server) => {
    const io = new Server(server, {
        cors: {
            origin: process.env.FRONTEND_URL || 'http://localhost:5173',
            credentials: true
        }
    })

    // Authenticate every Socket.IO connection
    io.use((socket, next) => {
        const token = getAccessToken(socket);

        if (!token) {
            return next(new Error('Access token is missing'));
        }

        try {
            const decoded = jwt.verify(
                token,
                process.env.ACCESS_TOKEN_SECRET
            );

            socket.user = {
                id: Number(decoded.id),
                role: decoded.role
            };

            next();

        } catch (err) {
            next(new Error('Invalid or expired access token'));
        }
    });

    return io;
};

const attachRedisAdapter = async (io) => {
    const pubClient = redisClient.duplicate();
    const subClient = redisClient.duplicate();

    const onError = (err) => {
        console.error('Redis socket adapter error:', err.message);
    };

    pubClient.on('error', onError);
    subClient.on('error', onError);

    await Promise.all([
        pubClient.connect(),
        subClient.connect()
    ]);

    io.adapter(createAdapter(pubClient, subClient));

    return { pubClient, subClient };
};

module.exports = { initializeSocket, attachRedisAdapter };
