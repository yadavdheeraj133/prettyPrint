
const cluster = require('cluster');
const os = require('os');
const http = require('http');

const totalCpu = os.cpus().length;

const MAX_RESTARTS = 5;
const RESTART_WINDOW = 60 * 1000;
const RESTART_DELAY = 3000;

if (cluster.isPrimary) {

    console.log(`Primary process ${process.pid} is running`);

    const restartAttempts = [];
    let isShuttingDown = false;

    // Start workers
    for (let i = 0; i < totalCpu; i++) {
        cluster.fork();
    }

    // Worker crash protection
    cluster.on('exit', (worker, code, signal) => {

        console.log(
            `Worker ${worker.process.pid} exited. Code: ${code}, Signal: ${signal}`
        );

        if (isShuttingDown) return;

        if (worker.exitedAfterDisconnect) {
            console.log('Worker disconnected intentionally. No restart needed.');
            return;
        }

        const currentTime = Date.now();

        // Remove old restart attempts
        while (
            restartAttempts.length > 0 &&
            currentTime - restartAttempts[0] > RESTART_WINDOW
        ) {
            restartAttempts.shift();
        }

        // Check restart limit
        if (restartAttempts.length >= MAX_RESTARTS) {
            console.error(
                'Worker restart limit exceeded. Automatic restart stopped.'
            );
            return;
        }

        restartAttempts.push(currentTime);

        console.log(`Restarting worker in ${RESTART_DELAY / 1000} seconds...`);

        setTimeout(() => {
            if (!isShuttingDown) {
                cluster.fork();
            }
        }, RESTART_DELAY);
    });

    // Graceful shutdown
    const shutdownPrimary = (signal) => {

        if (isShuttingDown) return;

        isShuttingDown = true;

        console.log(
            `Primary received ${signal}. Starting graceful shutdown...`
        );

        for (const worker of Object.values(cluster.workers)) {
            if (worker && !worker.isDead()) {
                worker.send({ type: 'shutdown' });
            }
        }

        const checkWorkers = () => {

            const activeWorkers = Object.values(cluster.workers)
                .filter(worker => worker && !worker.isDead());

            if (activeWorkers.length === 0) {
                console.log('All workers stopped. Primary shutting down.');
                process.exit(0);
            }

            setTimeout(checkWorkers, 500);
        };

        checkWorkers();
    };

    process.on('SIGINT', () => shutdownPrimary('SIGINT'));
    process.on('SIGTERM', () => shutdownPrimary('SIGTERM'));

} else {

    const app = require('./app.js');
    const { redisClient } = require('./src/config/redis.js');

    const { setOrderEvent } = require('./src/events/orderEvents.js');
    const { startUnpaidOrderCleanup } = require('./src/utils/unpaidOrderCleanup.js');
    const { initializeSocket, attachRedisAdapter } = require('./src/config/socket.js');

    const PORT = process.env.PORT || 8000;

    const server = http.createServer(app);

    const io = initializeSocket(server);

    setOrderEvent(io);

    startUnpaidOrderCleanup();

    let socketAdapterClients = null;

    // Start worker server
    const startServer = async () => {

        await redisClient.connect();

        socketAdapterClients = await attachRedisAdapter(io);

        server.listen(PORT, () => {
            console.log(
                `Worker ${process.pid} is running at http://localhost:${PORT}`
            );
        });
    };

    startServer().catch((err) => {
        console.error('Server startup failed:', err);
        process.exit(1);
    });

    // Worker graceful shutdown
    let isShuttingDown = false;

    process.on('message', async (message) => {

        if (message?.type !== 'shutdown' || isShuttingDown) return;

        isShuttingDown = true;

        console.log(`Worker ${process.pid} shutting down...`);

        try {

            await new Promise((resolve) => io.close(resolve));

            if (socketAdapterClients) {
                await Promise.all([
                    socketAdapterClients.pubClient.quit(),
                    socketAdapterClients.subClient.quit()
                ].map((promise) => promise.catch(() => {})));
            }

            if (redisClient.isOpen) {
                await redisClient.quit();
            }

            console.log(`Worker ${process.pid} shutdown completed.`);

            process.disconnect();

        } catch (error) {
            console.error('Worker shutdown failed:', error);
            process.exit(1);
        }
    });
}
