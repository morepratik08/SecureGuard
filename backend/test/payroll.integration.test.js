import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomBytes, randomUUID } from 'node:crypto';
import { bootstrapIntegrationTest } from './integration-test-bootstrap.js';

const { app, prisma, bcrypt } = await bootstrapIntegrationTest(process.env.SECUREGUARD_TEST_DATABASE_URL);
const runId = randomUUID().replaceAll('-', '').slice(0, 16).toLowerCase();
const emails = [`sgp7-admin-${runId}@example.test`, `sgp7-guard-${runId}@example.test`];
const password = `Phase7-${randomBytes(20).toString('base64url')}!9a`;
const ids = { users: [], guards: [], salaries: [], payments: [], audits: [], generatedPeriods: [] };
let connected = false;
let server;
let adminToken;
let guardToken;
let salaryId;
let forwarded = 1;

async function api(method, path, { token = adminToken, body } = {}) {
  const ip = forwarded++;
  const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-forwarded-for': `198.51.${Math.floor(ip / 250) % 250}.${(ip % 250) + 1}`,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { response, body: await response.json() };
}

async function login(email) {
  const result = await api('POST', '/api/auth/login', { token: null, body: { email, password } });
  assert.equal(result.response.status, 200, 'fixture login should succeed');
  return result.body.token;
}

async function findUnusedPayrollMonth() {
  const startYear = 2100 + (randomBytes(2).readUInt16BE(0) % 7000);
  const monthNumber = (randomBytes(1)[0] % 12) + 1;
  for (let offset = 0; offset < 32; offset += 1) {
    const year = Math.min(9999, startYear + offset);
    const candidate = new Date(Date.UTC(year, monthNumber - 1, 1));
    if (await prisma.salaries.count({ where: { salary_month: candidate } }) === 0) return candidate;
  }
  return null;
}

async function cleanup() {
  if (!connected) return;
  await prisma.$transaction(async (tx) => {
    const salaryRows = ids.guards.length
      ? await tx.salaries.findMany({ where: { guard_id: { in: ids.guards } }, select: { id: true } })
      : [];
    const salaryIds = [...new Set([...ids.salaries, ...salaryRows.map((row) => row.id)])];
    const paymentRows = salaryIds.length
      ? await tx.salary_payments.findMany({ where: { salary_id: { in: salaryIds } }, select: { id: true } })
      : [];
    const paymentIds = [...new Set([...ids.payments, ...paymentRows.map((row) => row.id)])];
    const payrollLogs = ids.users.length && ids.generatedPeriods.length
      ? await tx.audit_logs.findMany({ where: { user_id: ids.users[0], action: 'PAYROLL_GENERATED', entity_type: 'PAYROLL' }, select: { id: true, details: true } })
      : [];
    const auditIds = [...new Set([...ids.audits, ...payrollLogs.filter((row) => ids.generatedPeriods.includes(row.details?.salary_month)).map((row) => row.id)])];
    const auditOr = [];
    if (salaryIds.length) auditOr.push({ entity_type: 'SALARY', entity_id: { in: salaryIds } });
    if (paymentIds.length) auditOr.push({ entity_type: 'SALARY_PAYMENT', entity_id: { in: paymentIds } });
    if (auditOr.length) await tx.audit_logs.deleteMany({ where: { OR: auditOr } });
    if (auditIds.length) await tx.audit_logs.deleteMany({ where: { id: { in: auditIds } } });
    if (paymentIds.length) await tx.salary_payments.deleteMany({ where: { id: { in: paymentIds } } });
    if (salaryIds.length) await tx.salaries.deleteMany({ where: { id: { in: salaryIds } } });
    if (ids.guards.length) await tx.guards.deleteMany({ where: { id: { in: ids.guards } } });
    if (ids.users.length) await tx.users.deleteMany({ where: { id: { in: ids.users } } });
  });
}

before(async () => {
  await prisma.$connect();
  connected = true;
  const engines = await prisma.$queryRaw`SELECT TABLE_NAME AS table_name, ENGINE AS engine FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('salaries', 'salary_payments', 'audit_logs')`;
  assert.equal(engines.length, 3, 'salary and audit tables must exist in the selected test database');
  assert.ok(engines.every((table) => table.engine === 'InnoDB'), 'salary and audit tables must use InnoDB for locking and rollback checks');
  app.set('trust proxy', 'loopback');
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });

  const created = await prisma.$transaction(async (tx) => {
    const admin = await tx.users.create({ data: {
      name: `Phase 7 Admin ${runId}`, email: emails[0], password_hash: await bcrypt.hash(password, 4), role: 'ADMIN', is_active: true,
    }, select: { id: true, email: true } });
    const guardUser = await tx.users.create({ data: {
      name: `Phase 7 Guard ${runId}`, email: emails[1], password_hash: await bcrypt.hash(password, 4), role: 'GUARD', is_active: true,
    }, select: { id: true, email: true } });
    const guard = await tx.guards.create({ data: {
      user_id: guardUser.id, employee_code: `P7-${runId}`, joining_date: new Date('2025-01-01T00:00:00Z'),
      base_salary: '12345.67', employment_status: 'ACTIVE',
    } });
    return { admin, guardUser, guard };
  });
  ids.users.push(created.admin.id, created.guardUser.id);
  ids.guards.push(created.guard.id);
  adminToken = await login(created.admin.email);
  guardToken = await login(created.guardUser.email);
});

test('live concurrent payroll generation does not create duplicate guard-month rows', { concurrency: false }, async (t) => {
  const eligible = await prisma.guards.findMany({ where: { employment_status: { in: ['ACTIVE', 'ON_LEAVE'] } }, select: { id: true } });
  if (eligible.length !== 1 || eligible[0].id !== ids.guards[0]) {
    t.skip('Payroll generation affects all currently eligible guards; isolated live verification requires this fixture to be the only eligible guard in secureguard_test.');
    return;
  }
  const period = await findUnusedPayrollMonth();
  if (!period) {
    t.skip('Could not find an unused integration payroll month without touching existing salary rows.');
    return;
  }
  const month = period.toISOString().slice(0, 7);
  ids.generatedPeriods.push(period.toISOString().slice(0, 10));
  const [first, second] = await Promise.all([
    api('POST', '/api/payroll/generate', { body: { month } }),
    api('POST', '/api/payroll/generate', { body: { month } }),
  ]);
  assert.equal(first.response.status, 201);
  assert.equal(second.response.status, 201);
  assert.equal(first.body.payroll.created + second.body.payroll.created, 1);
  assert.equal(first.body.payroll.eligible_guards, 1);
  assert.equal(second.body.payroll.eligible_guards, 1);
  const rows = await prisma.salaries.findMany({ where: { salary_month: period, guard_id: ids.guards[0] }, select: { id: true } });
  assert.equal(rows.length, 1);
  ids.salaries.push(...rows.map((row) => row.id));
  const auditRows = await prisma.audit_logs.findMany({ where: { user_id: ids.users[0], action: 'PAYROLL_GENERATED', entity_type: 'PAYROLL' }, select: { id: true, details: true } });
  ids.audits.push(...auditRows.filter((row) => row.details?.salary_month === period.toISOString().slice(0, 10)).map((row) => row.id));
  assert.equal(ids.audits.length, 2);
});

after(async () => {
  try {
    if (server?.listening) await new Promise((resolve) => server.close(resolve));
    await cleanup();
  } finally {
    await prisma.$disconnect();
  }
});

test('live payroll salary access, exact amounts, approval, payment locking, and audit records', { concurrency: false }, async (t) => {
  const period = await findUnusedPayrollMonth();
  if (!period) {
    t.skip('Could not find an unused integration payroll month without touching existing salary rows.');
    return;
  }
  const month = period.toISOString().slice(0, 7);
  const created = await api('POST', '/api/salaries', { body: {
    guard_id: ids.guards[0].toString(), salary_month: month, overtime_amount: '0.33', deductions: '0.10',
  } });
  assert.equal(created.response.status, 201);
  salaryId = BigInt(created.body.salary.id);
  ids.salaries.push(salaryId);
  assert.equal(created.body.salary.base_salary, '12345.67');
  assert.equal(created.body.salary.gross_salary, '12346.00');
  assert.equal(created.body.salary.net_salary, '12345.90');
  const summary = await api('GET', `/api/payroll/summary?month=${month}`);
  assert.equal(summary.response.status, 200);
  assert.equal(summary.body.summary.total_salary_records, 1);
  assert.equal(summary.body.summary.total_payroll, '12345.90');

  const duplicate = await api('POST', '/api/salaries', { body: { guard_id: ids.guards[0].toString(), salary_month: month } });
  assert.equal(duplicate.response.status, 409);
  assert.equal((await api('POST', '/api/salaries', { token: guardToken, body: { guard_id: ids.guards[0].toString(), salary_month: month } })).response.status, 403);
  assert.equal((await api('GET', `/api/salaries/${salaryId}`, { token: guardToken })).response.status, 200);
  const unrelated = await api('GET', `/api/salaries/${salaryId}`, { token: null });
  assert.equal(unrelated.response.status, 401);

  const updated = await api('PATCH', `/api/salaries/${salaryId}`, { body: { deductions: '0.20' } });
  assert.equal(updated.response.status, 200);
  assert.equal(updated.body.salary.overtime_amount, '0.33');
  assert.equal(updated.body.salary.net_salary, '12345.80');
  assert.equal((await api('POST', `/api/salaries/${salaryId}/approve`)).response.status, 200);

  const originalTransaction = prisma.$transaction;
  prisma.$transaction = function (callback, ...options) {
    return originalTransaction.call(prisma, (tx) => callback(new Proxy(tx, {
      get(target, property) {
        const value = Reflect.get(target, property, target);
        if (property === 'salary_payments') return new Proxy(value, {
          get(delegate, method) {
            if (method === 'create') return async () => { throw new Error('Injected payment insert failure for rollback verification.'); };
            const member = Reflect.get(delegate, method, delegate);
            return typeof member === 'function' ? member.bind(delegate) : member;
          },
        });
        return typeof value === 'function' ? value.bind(target) : value;
      },
    })), ...options);
  };
  try {
    const failedPayment = await api('POST', `/api/salaries/${salaryId}/payments`, { body: { amount: '1.00', payment_method: 'CASH', transaction_reference: `P7-${runId}-ROLLBACK` } });
    assert.equal(failedPayment.response.status, 500);
    assert.equal((await prisma.salaries.findUnique({ where: { id: salaryId }, select: { status: true } })).status, 'APPROVED');
    assert.equal(await prisma.salary_payments.count({ where: { salary_id: salaryId } }), 0);
  } finally { prisma.$transaction = originalTransaction; }

  const paymentInput = { amount: '10000.00', payment_method: 'BANK_TRANSFER', transaction_reference: `P7-${runId}-A` };
  const attempts = await Promise.all([
    api('POST', `/api/salaries/${salaryId}/payments`, { body: paymentInput }),
    api('POST', `/api/salaries/${salaryId}/payments`, { body: paymentInput }),
  ]);
  assert.deepEqual(attempts.map((result) => result.response.status).sort(), [201, 409]);
  const payment = attempts.find((result) => result.response.status === 201).body.salary;
  assert.equal(payment.status, 'PARTIALLY_PAID');
  const rowsAfterRace = await prisma.salary_payments.findMany({ where: { salary_id: salaryId }, select: { id: true } });
  ids.payments.push(...rowsAfterRace.map((row) => row.id));
  assert.equal(rowsAfterRace.length, 1, 'row lock should permit only one concurrent payment with the same reference');

  const duplicateReference = await api('POST', `/api/salaries/${salaryId}/payments`, { body: { ...paymentInput, amount: '1.00' } });
  assert.equal(duplicateReference.response.status, 409);
  const overpayment = await api('POST', `/api/salaries/${salaryId}/payments`, { body: { amount: '2345.81', payment_method: 'CASH' } });
  assert.equal(overpayment.response.status, 409);
  const finalPayment = await api('POST', `/api/salaries/${salaryId}/payments`, { body: { amount: '2345.80', payment_method: 'CASH' } });
  assert.equal(finalPayment.response.status, 201);
  assert.equal(finalPayment.body.salary.status, 'PAID');
  assert.equal(finalPayment.body.salary.outstanding_amount, '0.00');
  const history = await api('GET', `/api/salaries/${salaryId}/payments`, { token: guardToken });
  assert.equal(history.response.status, 200);
  assert.equal(history.body.payments.length, 2);
  ids.payments.splice(0, ids.payments.length, ...(await prisma.salary_payments.findMany({ where: { salary_id: salaryId }, select: { id: true } })).map((row) => row.id));
  assert.ok((await prisma.audit_logs.findMany({ where: { entity_type: 'SALARY', entity_id: salaryId } })).some((row) => row.action === 'SALARY_APPROVED'));
  assert.ok((await prisma.audit_logs.findMany({ where: { entity_type: 'SALARY_PAYMENT', entity_id: { in: ids.payments } } })).some((row) => row.action === 'SALARY_PAYMENT_RECORDED'));
  assert.equal(await prisma.salary_payments.count({ where: { salary_id: salaryId, status: 'COMPLETED' } }), 2);
});
