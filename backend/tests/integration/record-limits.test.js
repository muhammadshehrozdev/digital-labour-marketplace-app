// Module 8: the limits per network. A file of its own, because the settings are read once per process (set low here).
import { test, expect, beforeAll, afterAll } from 'vitest';
import { startTestDb, stopTestDb } from '../helpers/testDb.js';
import { api } from '../helpers/api.js';
import { acceptedBooking, act, makeCustomer, makeWorker } from '../helpers/module4.js';

let app;
beforeAll(async () => {
  process.env.UPLOAD_RATE_LIMIT = '2';
  process.env.CHECK_RATE_LIMIT = '3';
  const { createApp } = await import('../../app.js');
  await startTestDb();
  app = createApp();
}, 120000);
afterAll(stopTestDb);

test('the upload limiter covers the photos of the work, however the address is written, and nothing else of a booking', async () => {
  const [worker, customer] = [await makeWorker(app), await makeCustomer(app)];
  const b = await acceptedBooking(app, customer, worker);
  const send = (path) => api(app, worker.cookie).post(`/api/bookings/${b._id}/${path}`).send({});
  expect([(await send('photos')).status, (await send('Photos/')).status]).toEqual([400, 400]);
  const blocked = await send('photos/');
  expect([blocked.status, blocked.body.code]).toEqual([429, 'RATE_LIMIT_UPLOAD']);
  expect((await act(app, worker, b._id, 'confirm-done')).status).toBe(200);
});

test('the receipt check: a limit per network, for everybody without login', async () => {
  const send = () => api(app).post('/api/records/check').send({ receipt: 'hello' });
  expect([(await send()).body, (await send()).body, (await send()).body]).toEqual([{ result: 'not_ours' }, { result: 'not_ours' }, { result: 'not_ours' }]);
  const blocked = await send();
  expect([blocked.status, blocked.body.code]).toEqual([429, 'RATE_LIMIT_CHECK']);
});
