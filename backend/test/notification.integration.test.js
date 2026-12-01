import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { bootstrapIntegrationTest } from './integration-test-bootstrap.js';

const { app, prisma, bcrypt } = await bootstrapIntegrationTest(process.env.SECUREGUARD_TEST_DATABASE_URL);
const runId = randomUUID().replaceAll('-', '').slice(0, 16);
const emails = [`p10-notify-a-${runId}@example.test`, `p10-notify-b-${runId}@example.test`];
const password = 'Phase10-Integration-Passphrase!';
let ids = [];
let server; let baseUrl; let connected = false; let tokenA; let tokenB;

async function request(path, { method = 'GET', token, body } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { response, body: await response.json() };
}

async function cleanup() {
  const users = await prisma.users.findMany({ where: { email: { in: emails } }, select: { id: true } });
  ids = users.map((user) => user.id);
  if (ids.length) await prisma.notifications.deleteMany({ where: { user_id: { in: ids } } });
  if (ids.length) await prisma.users.deleteMany({ where: { id: { in: ids } } });
}

before(async () => {
  await prisma.$connect(); connected = true;
  const password_hash = await bcrypt.hash(password, 10);
  for (let index = 0; index < emails.length; index += 1) {
    await prisma.users.create({ data: { name: `Phase 10 Notification ${index}`, email: emails[index], password_hash, role: 'ADMIN', is_active: true } });
  }
  const users = await prisma.users.findMany({ where: { email: { in: emails } }, select: { id: true } }); ids = users.map((user) => user.id);
  await prisma.notifications.createMany({ data: [
    { user_id: ids[0], title: 'First notice', message: 'A private update.', is_read: false },
    { user_id: ids[0], title: 'Earlier notice', message: 'A previous private update.', is_read: true },
    { user_id: ids[1], title: 'Other account notice', message: 'Must remain private.', is_read: false },
  ] });
  server = app.listen(0);
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  for (let index = 0; index < emails.length; index += 1) {
    const result = await request('/api/auth/login', { method: 'POST', body: { email: emails[index], password } });
    assert.equal(result.response.status, 200); if (index === 0) tokenA = result.body.token; else tokenB = result.body.token;
  }
});

after(async () => {
  try { if (server) await new Promise((resolve) => server.close(resolve)); await cleanup(); }
  finally { if (connected) await prisma.$disconnect(); }
});

test('live notification history paginates, filters and counts only the authenticated user', async () => {
  const page = await request('/api/notifications?page=1&pageSize=1&read=false', { token: tokenA });
  assert.equal(page.response.status, 200); assert.equal(page.body.pagination.total, 1); assert.equal(page.body.notifications.length, 1);
  assert.equal(page.body.notifications[0].title, 'First notice'); assert.equal(page.body.notifications[0].user_id, undefined);
  const count = await request('/api/notifications/unread-count', { token: tokenA });
  assert.equal(count.response.status, 200); assert.equal(count.body.unreadCount, 1);
  const invalid = await request('/api/notifications?pageSize=1000', { token: tokenA }); assert.equal(invalid.response.status, 400);
});

test('live read operations enforce notification ownership and leave other users untouched', async () => {
  const foreignId = (await prisma.notifications.findFirst({ where: { user_id: ids[1] }, select: { id: true } })).id.toString();
  const denied = await request(`/api/notifications/${foreignId}/read`, { method: 'PATCH', token: tokenA });
  assert.equal(denied.response.status, 404);
  const remainsUnread = await prisma.notifications.findFirst({ where: { id: BigInt(foreignId), user_id: ids[1], is_read: false } }); assert.ok(remainsUnread);
  const own = await prisma.notifications.findFirst({ where: { user_id: ids[0], is_read: false }, select: { id: true } });
  const marked = await request(`/api/notifications/${own.id}/read`, { method: 'PATCH', token: tokenA }); assert.equal(marked.response.status, 200);
  const all = await request('/api/notifications/read-all', { method: 'PATCH', token: tokenA }); assert.equal(all.response.status, 200);
  assert.equal(await prisma.notifications.count({ where: { user_id: ids[0], is_read: false } }), 0);
  assert.equal(await prisma.notifications.count({ where: { user_id: ids[1], is_read: false } }), 1);
  const otherHistory = await request('/api/notifications', { token: tokenB }); assert.deepEqual(otherHistory.body.notifications.map((row) => row.title), ['Other account notice']);
});
