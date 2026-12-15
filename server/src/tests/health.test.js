const request = require('supertest');
const { createApp } = require('../app');
const { connectDb, disconnectDb } = require('../db');

describe('GET /api/health', () => {
  const app = createApp();

  afterAll(async () => {
    await disconnectDb();
  });

  it('returns 503 when the database is disconnected', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: 'degraded', db: 'disconnected' });
  });

  it('returns 200 when the database is connected', async () => {
    await connectDb('pglite:memory');
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', db: 'connected' });
  }, 120000);
});
