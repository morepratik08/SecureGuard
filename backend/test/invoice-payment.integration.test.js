import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createHmac, randomUUID } from 'node:crypto';
import { bootstrapIntegrationTest } from './integration-test-bootstrap.js';

const { app, prisma, bcrypt } = await bootstrapIntegrationTest(process.env.SECUREGUARD_TEST_DATABASE_URL);
const runId = randomUUID().replaceAll('-', '').slice(0, 18);
const password = 'Phase8-Integration-Passphrase!';
const fixtureEmails = ['admin', 'client', 'other', 'guard', 'supervisor', 'superadmin'].map((kind) => `p8-${kind}-${runId}@example.test`);
const invoiceNumber = `P8-${runId}`;
const ids = { users: [], clients: [], guards: [], supervisors: [], invoices: [], payments: [], events: [] };
const originalFetch = globalThis.fetch;
let server; let baseUrl; let adminToken; let clientToken; let otherClientToken; let mockOrder = 0;
let connected = false;
process.env.RAZORPAY_KEY_ID = 'phase8_test_key';
process.env.RAZORPAY_KEY_SECRET = 'phase8_test_secret';
process.env.RAZORPAY_WEBHOOK_SECRET = 'phase8_webhook_test_secret';
globalThis.fetch = async (_url, options) => {
  assert.equal(options.method, 'POST');
  const payload = JSON.parse(options.body);
  mockOrder += 1;
  return new Response(JSON.stringify({ id: `order_phase8_${runId}_${mockOrder}`, amount: payload.amount, currency: payload.currency }), { status: 200, headers: { 'content-type': 'application/json' } });
};

async function request(path, { method = 'GET', token, body, headers = {} } = {}) {
  return originalFetch(`${baseUrl}${path}`, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers }, ...(body !== undefined ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}) });
}
async function login(email) {
  const response = await request('/api/auth/login', { method: 'POST', body: { email, password } });
  assert.equal(response.status, 200);
  return (await response.json()).token;
}
async function cleanup() {
  // Recover exact run-scoped fixture IDs if a request committed but failed before the test recorded its response.
  const users = await prisma.users.findMany({ where: { email: { in: fixtureEmails } }, select: { id: true } });
  ids.users = [...new Set([...ids.users, ...users.map((row) => row.id)])];
  const invoice = await prisma.invoices.findUnique({ where: { invoice_number: invoiceNumber }, select: { id: true } });
  if (invoice && !ids.invoices.includes(invoice.id)) ids.invoices.push(invoice.id);
  if (ids.invoices.length) {
    const payments = await prisma.payments.findMany({ where: { invoice_id: { in: ids.invoices } }, select: { id: true } });
    ids.payments = [...new Set([...ids.payments, ...payments.map((row) => row.id)])];
  }
  const event = await prisma.payment_webhook_events.findUnique({ where: { event_id: `evt_phase8_${runId}` }, select: { event_id: true } });
  if (event && !ids.events.includes(event.event_id)) ids.events.push(event.event_id);
  const [clients, guards, supervisors] = await Promise.all([
    prisma.clients.findMany({ where: { user_id: { in: ids.users } }, select: { id: true } }),
    prisma.guards.findMany({ where: { user_id: { in: ids.users } }, select: { id: true } }),
    prisma.supervisors.findMany({ where: { user_id: { in: ids.users } }, select: { id: true } }),
  ]);
  ids.clients = [...new Set([...ids.clients, ...clients.map((row) => row.id)])];
  ids.guards = [...new Set([...ids.guards, ...guards.map((row) => row.id)])];
  ids.supervisors = [...new Set([...ids.supervisors, ...supervisors.map((row) => row.id)])];
  await prisma.$transaction(async (tx) => {
    if (ids.events.length) await tx.payment_webhook_events.deleteMany({ where: { event_id: { in: ids.events } } });
    if (ids.invoices.length) await tx.invoice_items.deleteMany({ where: { invoice_id: { in: ids.invoices } } });
    if (ids.payments.length) await tx.payments.deleteMany({ where: { id: { in: ids.payments } } });
    if (ids.invoices.length) await tx.invoices.deleteMany({ where: { id: { in: ids.invoices } } });
    if (ids.users.length || ids.invoices.length || ids.payments.length) await tx.audit_logs.deleteMany({ where: { OR: [ ...(ids.users.length ? [{ user_id: { in: ids.users } }] : []), ...(ids.invoices.length ? [{ entity_type: 'INVOICE', entity_id: { in: ids.invoices } }] : []), ...(ids.payments.length ? [{ entity_type: 'PAYMENT', entity_id: { in: ids.payments } }] : []) ] } });
    if (ids.clients.length) await tx.clients.deleteMany({ where: { id: { in: ids.clients } } });
    if (ids.guards.length) await tx.guards.deleteMany({ where: { id: { in: ids.guards } } });
    if (ids.supervisors.length) await tx.supervisors.deleteMany({ where: { id: { in: ids.supervisors } } });
    if (ids.users.length) await tx.users.deleteMany({ where: { id: { in: ids.users } } });
  });
}

before(async () => {
  await prisma.$connect();
  connected = true;
  const engines = await prisma.$queryRaw`SELECT TABLE_NAME AS table_name, ENGINE AS engine FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('invoices', 'invoice_items', 'payments', 'payment_webhook_events', 'audit_logs')`;
  assert.equal(engines.length, 5, 'Phase 8 tables must exist in the dedicated test database');
  assert.ok(engines.every((table) => table.engine === 'InnoDB'), 'Phase 8 and audit tables must use InnoDB');
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  const created = await prisma.$transaction(async (tx) => {
    const admin = await tx.users.create({ data: { name: 'Phase 8 Admin', email: fixtureEmails[0], password_hash: await bcrypt.hash(password, 4), role: 'ADMIN', is_active: true } });
    const clientUser = await tx.users.create({ data: { name: 'Phase 8 Client', email: fixtureEmails[1], password_hash: await bcrypt.hash(password, 4), role: 'CLIENT', is_active: true } });
    const otherUser = await tx.users.create({ data: { name: 'Phase 8 Other Client', email: fixtureEmails[2], password_hash: await bcrypt.hash(password, 4), role: 'CLIENT', is_active: true } });
    const guardUser = await tx.users.create({ data: { name: 'Phase 8 Guard', email: fixtureEmails[3], password_hash: await bcrypt.hash(password, 4), role: 'GUARD', is_active: true } });
    const supervisorUser = await tx.users.create({ data: { name: 'Phase 8 Supervisor', email: fixtureEmails[4], password_hash: await bcrypt.hash(password, 4), role: 'SUPERVISOR', is_active: true } });
    const superAdmin = await tx.users.create({ data: { name: 'Phase 8 Super Admin', email: fixtureEmails[5], password_hash: await bcrypt.hash(password, 4), role: 'SUPER_ADMIN', is_active: true } });
    const client = await tx.clients.create({ data: { user_id: clientUser.id, company_name: `Phase 8 ${runId}`, status: 'ACTIVE' } });
    const otherClient = await tx.clients.create({ data: { user_id: otherUser.id, company_name: `Phase 8 Other ${runId}`, status: 'ACTIVE' } });
    const guard = await tx.guards.create({ data: { user_id: guardUser.id, employee_code: `P8G-${runId}`, joining_date: new Date('2025-01-01T00:00:00Z'), base_salary: '100.00', employment_status: 'ACTIVE' } });
    const supervisor = await tx.supervisors.create({ data: { user_id: supervisorUser.id, employee_code: `P8S-${runId}`, joining_date: new Date('2025-01-01T00:00:00Z'), status: 'ACTIVE' } });
    return { admin, clientUser, otherUser, guardUser, supervisorUser, superAdmin, client, otherClient, guard, supervisor };
  });
  ids.users.push(created.admin.id, created.clientUser.id, created.otherUser.id, created.guardUser.id, created.supervisorUser.id, created.superAdmin.id);
  ids.clients.push(created.client.id, created.otherClient.id);
  ids.guards.push(created.guard.id); ids.supervisors.push(created.supervisor.id);
  adminToken = await login(created.admin.email); clientToken = await login(created.clientUser.email); otherClientToken = await login(created.otherUser.email);
  const superAdminToken = await login(created.superAdmin.email); const guardToken = await login(created.guardUser.email); const supervisorToken = await login(created.supervisorUser.email);
  assert.equal((await request('/api/invoices', { token: superAdminToken })).status, 200);
  assert.equal((await request('/api/invoices', { token: guardToken })).status, 403);
  assert.equal((await request('/api/invoices', { token: supervisorToken })).status, 403);
});

after(async () => {
  globalThis.fetch = originalFetch;
  if (server) await new Promise((resolve) => server.close(resolve));
  try { if (connected) await cleanup(); } finally { await prisma.$disconnect(); }
});

test('live invoice creation, client ownership, payment lifecycle, webhook idempotency and audit', async () => {
  const client = await prisma.clients.findUnique({ where: { user_id: ids.users[1] } });
  const createdResponse = await request('/api/invoices', { method: 'POST', token: adminToken, body: { client_id: client.id.toString(), invoice_number: invoiceNumber, issue_date: '2026-01-01', due_date: '2026-02-01', status: 'ISSUED', items: [{ description: 'Guard coverage', quantity: 2, unit_price: '125.25' }] } });
  assert.equal(createdResponse.status, 201);
  const createdBody = await createdResponse.json(); const invoice = createdBody.invoice;
  assert.equal(invoice.total_amount, '250.50'); assert.equal(invoice.tax_amount, '0.00');
  ids.invoices.push(BigInt(invoice.id));
  const directInvoice = await prisma.invoices.findUnique({ where: { id: BigInt(invoice.id) }, include: { invoice_items: true } });
  assert.equal(directInvoice.invoice_items.length, 1); assert.equal(directInvoice.invoice_items[0].amount.toFixed(2), '250.50');

  const own = await request(`/api/invoices/${invoice.id}`, { token: clientToken }); assert.equal(own.status, 200);
  const other = await request(`/api/invoices/${invoice.id}`, { token: otherClientToken }); assert.equal(other.status, 404);
  const forbiddenCreate = await request('/api/invoices', { method: 'POST', token: clientToken, body: { client_id: client.id.toString(), invoice_number: 'client-controlled', issue_date: '2026-01-01', due_date: '2026-01-02', items: [{ description: 'x', quantity: 1, unit_price: '1.00' }] } });
  assert.equal(forbiddenCreate.status, 403);

  const orderResponse = await request('/api/payments/create-order', { method: 'POST', token: clientToken, body: { invoice_id: invoice.id } }); assert.equal(orderResponse.status, 201);
  const order = (await orderResponse.json()).order; assert.equal(order.amount, 25050); assert.equal(order.currency, 'INR');
  const storedPayment = await prisma.payments.findUnique({ where: { razorpay_order_id: order.order_id } }); ids.payments.push(storedPayment.id);
  const secondOrder = await request('/api/payments/create-order', { method: 'POST', token: clientToken, body: { invoice_id: invoice.id } }); assert.equal(secondOrder.status, 409);
  const pendingCancel = await request(`/api/invoices/${invoice.id}`, { method: 'PATCH', token: adminToken, body: { status: 'CANCELLED' } }); assert.equal(pendingCancel.status, 409);
  const signature = createHmac('sha256', process.env.RAZORPAY_KEY_SECRET).update(`${order.order_id}|pay_phase8_${runId}`).digest('hex');
  const verified = await request('/api/payments/verify', { method: 'POST', token: clientToken, body: { razorpay_order_id: order.order_id, razorpay_payment_id: `pay_phase8_${runId}`, razorpay_signature: signature } });
  assert.equal(verified.status, 200); assert.equal((await verified.json()).payment.status, 'PENDING');
  assert.equal((await prisma.invoices.findUnique({ where: { id: BigInt(invoice.id) } })).status, 'ISSUED', 'browser signature alone must not mark invoice paid');

  const eventId = `evt_phase8_${runId}`; const raw = Buffer.from(JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: `pay_phase8_${runId}`, order_id: order.order_id, amount: 25050 } } } }));
  const webhookSignature = createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET).update(raw).digest('hex');
  const webhook = await request('/api/webhooks/razorpay', { method: 'POST', body: raw, headers: { 'content-type': 'application/json', 'x-razorpay-event-id': eventId, 'x-razorpay-signature': webhookSignature } });
  assert.equal(webhook.status, 200); assert.equal((await webhook.json()).duplicate, false); ids.events.push(eventId);
  const duplicate = await request('/api/webhooks/razorpay', { method: 'POST', body: raw, headers: { 'content-type': 'application/json', 'x-razorpay-event-id': eventId, 'x-razorpay-signature': webhookSignature } });
  assert.equal(duplicate.status, 200); assert.equal((await duplicate.json()).duplicate, true);
  const finalInvoice = await prisma.invoices.findUnique({ where: { id: BigInt(invoice.id) } }); const finalPayment = await prisma.payments.findUnique({ where: { id: storedPayment.id } });
  assert.equal(finalInvoice.status, 'PAID'); assert.equal(finalPayment.status, 'SUCCESS');
  assert.equal(await prisma.payment_webhook_events.count({ where: { event_id: eventId } }), 1);
  assert.ok(await prisma.audit_logs.count({ where: { entity_type: 'INVOICE', entity_id: BigInt(invoice.id), action: 'INVOICE_CREATED' } }));
  assert.ok(await prisma.audit_logs.count({ where: { entity_type: 'PAYMENT', entity_id: storedPayment.id, action: 'PAYMENT_SUCCEEDED' } }));
});

test('live invoice transaction rolls back invalid-client creation and duplicate invoice numbers hit MySQL uniqueness', async () => {
  const beforeCount = await prisma.invoices.count();
  const invalid = await request('/api/invoices', { method: 'POST', token: adminToken, body: { client_id: '9223372036854775807', invoice_number: `P8-INVALID-${runId}`, issue_date: '2026-01-01', due_date: '2026-02-01', items: [{ description: 'x', quantity: 1, unit_price: '1.00' }] } });
  assert.equal(invalid.status, 400);
  assert.equal(await prisma.invoices.count(), beforeCount);
  const duplicate = await request('/api/invoices', { method: 'POST', token: adminToken, body: { client_id: (await prisma.clients.findUnique({ where: { user_id: ids.users[1] } })).id.toString(), invoice_number: `P8-${runId}`, issue_date: '2026-01-01', due_date: '2026-02-01', items: [{ description: 'x', quantity: 1, unit_price: '1.00' }] } });
  assert.equal(duplicate.status, 409);
  assert.equal(await prisma.invoices.count({ where: { invoice_number: invoiceNumber } }), 1);
});
