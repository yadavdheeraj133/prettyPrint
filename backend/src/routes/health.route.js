const express = require('express');
const { pool } = require('../config/db');
const { redisClient } = require('../config/redis');
const os = require('os');

const router = express.Router();

router.get('/', async (req, res) => {
    let prettyprint = 'down';
    let redis = 'down';

    try {
        await pool.query('SELECT 1');
        prettyprint = 'up';
    } catch (err) {
        prettyprint = 'down';
    }

    //ping pong
    try {
        await redisClient.ping();
        redis = 'up';
    } catch (err) {
        redis = 'down';
    }

    return res.json({
        success: true,
        data: {
            status: 'ok',
            prettyprint,
            redis,
            cpuCore: os.cpus().length,
            uptimeSeconds: Math.round(process.uptime()),
            totalMemoryMB: Math.round(os.totalmem() / 1024 / 1024),
            freeMemoryMB: Math.round(os.freemem() / 1024 / 1024),
            platform: os.platform()
        }
    });
});

module.exports = router;