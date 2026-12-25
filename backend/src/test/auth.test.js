jest.mock('../config/redis.js', () => ({
    redisClient: {
        get: jest.fn(),
        set: jest.fn(),
        del: jest.fn()
    }
}));

const request = require('supertest');
const app = require('../../app.js');

describe('Express App', () => {
    test('should return 200 for health check', async () => {
        const response = await request(app).get('/api/health');

        expect(response.statusCode).toBe(200);
    });
});