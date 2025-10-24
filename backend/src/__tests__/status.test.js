import app from '../app';
import request from 'supertest';

describe('GET /api/health', () => {
    it('should return a healthy status', async () => {
        const res = await request(app).get('/api/health');
        expect(res.statusCode).toEqual(200);
        expect(res.body.status).toEqual('healthy');
    });
});
