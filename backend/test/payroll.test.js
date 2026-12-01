import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Prisma } from '@prisma/client';
import client from '../src/config/prisma.js';
import { calculateSalary, generatePayroll, getSalary, listSalaries, recordSalaryPayment } from '../src/services/salary.service.js';
import { validatePayrollGenerate, validateSalaryCreate, validateSalaryPayment, validateSalaryUpdate } from '../src/validators/salary.validator.js';

const original = {
  transaction: client.$transaction,
  salaryFindFirst: client.salaries.findFirst,
  salaryFindMany: client.salaries.findMany,
  salaryCount: client.salaries.count,
};

test('salary calculations use exact decimal arithmetic and reject invalid totals', () => {
  assert.deepEqual(calculateSalary({ baseSalary: '18000.10', overtimeAmount: '0.20', deductions: '0.30' }), {
    base_salary: '18000.10', overtime_amount: '0.20', deductions: '0.30', gross_salary: '18000.30', net_salary: '18000.00',
  });
  assert.throws(() => calculateSalary({ baseSalary: '10.00', overtimeAmount: '0.00', deductions: '10.01' }), (error) => error.statusCode === 400);
  assert.throws(() => calculateSalary({ baseSalary: '-1.00' }), (error) => error.statusCode === 400);
});

test('salary and payment validators accept schema-supported fields and reject invalid amounts', () => {
  const salary = validateSalaryCreate({ guard_id: '42', salary_month: '2026-04', overtime_amount: '10.25', deductions: '5' });
  assert.equal(salary.guard_id, 42n);
  assert.equal(salary.salary_month.toISOString().slice(0, 10), '2026-04-01');
  assert.throws(() => validateSalaryCreate({ guard_id: '42', salary_month: '2026-13', base_salary: '1' }), (error) => error.statusCode === 400);
  assert.throws(() => validateSalaryUpdate({ net_salary: '100.00' }), (error) => error.statusCode === 400);
  assert.throws(() => validateSalaryUpdate({ deductions: '-0.01' }), (error) => error.statusCode === 400);
  assert.throws(() => validatePayrollGenerate({ month: '2026-03', attendance_adjustment: '10' }), (error) => error.statusCode === 400);
  const payment = validateSalaryPayment({ amount: '0.01', payment_method: 'UPI', transaction_reference: 'TX-1' });
  assert.equal(payment.amount, '0.01');
  assert.equal(payment.payment_method, 'UPI');
  assert.throws(() => validateSalaryPayment({ amount: '0', payment_method: 'UPI' }), (error) => error.statusCode === 400);
  assert.throws(() => validateSalaryPayment({ amount: '10.00', payment_method: 'CARD' }), (error) => error.statusCode === 400);
});

test('payroll generation uses only active and on-leave guards and relies on the monthly unique key', async () => {
  const calls = [];
  client.$transaction = async (callback) => callback({
    guards: { findMany: async (args) => { calls.push(['guards', args]); return [{ id: 21n, base_salary: new Prisma.Decimal('25000.00') }]; } },
    salaries: { createMany: async (args) => { calls.push(['createMany', args]); return { count: 1 }; } },
    audit_logs: { create: async ({ data }) => calls.push(['audit', data]) },
  });
  try {
    const result = await generatePayroll({ actor: { id: '1', role: 'ADMIN' }, month: new Date('2026-04-01T00:00:00.000Z') });
    assert.deepEqual(result, { month: '2026-04-01', eligible_guards: 1, created: 1, skipped: 0 });
    assert.deepEqual(calls[0][1].where.employment_status.in, ['ACTIVE', 'ON_LEAVE']);
    assert.equal(calls[1][1].skipDuplicates, true);
    assert.equal(calls[1][1].data[0].net_salary.toFixed(2), '25000.00');
    assert.equal(calls[2][1].action, 'PAYROLL_GENERATED');
  } finally { client.$transaction = original.transaction; }
});

test('guard salary access is limited to that guard profile', async () => {
  let seen;
  client.salaries.findFirst = async ({ where }) => { seen = where; return null; };
  try {
    await assert.rejects(getSalary({ id: '77', role: 'GUARD' }, '99'), (error) => error.statusCode === 404);
    assert.deepEqual(seen.guards, { is: { user_id: 77n } });
    await assert.rejects(getSalary({ id: '77', role: 'SUPERVISOR' }, '99'), (error) => error.statusCode === 403);
  } finally { client.salaries.findFirst = original.salaryFindFirst; }
});

test('salary search filters are combined with guard ownership scope', async () => {
  let seen;
  client.salaries.findMany = async ({ where }) => { seen = where; return []; };
  client.salaries.count = async () => 0;
  try {
    await listSalaries({ id: '77', role: 'GUARD' }, { page: 1, pageSize: 20, search: 'other' });
    assert.deepEqual(seen.AND[0].guards, { is: { user_id: 77n } });
    assert.ok(seen.AND.some((clause) => clause.guards?.is?.OR));
  } finally {
    client.salaries.findMany = original.salaryFindMany;
    client.salaries.count = original.salaryCount;
  }
});

test('payment recording locks salary, supports partial payment, rejects overpayment, and audits transactionally', async () => {
  const row = {
    id: 90n, salary_month: new Date('2026-04-01T00:00:00Z'), base_salary: new Prisma.Decimal('100.00'),
    overtime_amount: new Prisma.Decimal('0.00'), deductions: new Prisma.Decimal('0.00'), gross_salary: new Prisma.Decimal('100.00'),
    net_salary: new Prisma.Decimal('100.00'), status: 'APPROVED', created_at: new Date(),
    guards: { id: 31n, employee_code: 'G-31', users: { id: 77n, name: 'Test Guard' } }, salary_payments: [],
  };
  const events = [];
  client.$transaction = async (callback) => callback({
    $queryRaw: async () => [{ id: row.id, net_salary: row.net_salary, status: row.status }],
    salary_payments: {
      findFirst: async ({ where }) => row.salary_payments.find((payment) => payment.transaction_reference === where.transaction_reference) ?? null,
      aggregate: async () => ({ _sum: { amount: row.salary_payments.filter((payment) => payment.status === 'COMPLETED').reduce((sum, payment) => sum.plus(payment.amount), new Prisma.Decimal(0)) } }),
      create: async ({ data }) => { const payment = { id: BigInt(row.salary_payments.length + 1), ...data, created_at: new Date() }; row.salary_payments.push(payment); return payment; },
    },
    salaries: { update: async ({ data }) => { row.status = data.status; return row; } },
    audit_logs: { create: async ({ data }) => { events.push(data); } },
  });
  client.salaries.findFirst = async () => row;
  try {
    const first = await recordSalaryPayment({ actor: { id: '1', role: 'ADMIN' }, salaryId: '90', input: { amount: '40.00', payment_method: 'BANK_TRANSFER', transaction_reference: 'TX-40', payment_date: new Date() } });
    assert.equal(first.status, 'PARTIALLY_PAID');
    assert.equal(first.paid_amount, '40.00');
    const second = await recordSalaryPayment({ actor: { id: '1', role: 'ADMIN' }, salaryId: '90', input: { amount: '60.00', payment_method: 'CASH', transaction_reference: 'TX-60', payment_date: new Date() } });
    assert.equal(second.status, 'PAID');
    assert.equal(second.outstanding_amount, '0.00');
    assert.equal(events.length, 2);
    await assert.rejects(recordSalaryPayment({ actor: { id: '1', role: 'ADMIN' }, salaryId: '90', input: { amount: '0.01', payment_method: 'UPI', transaction_reference: 'TX-OVER', payment_date: new Date() } }), (error) => error.statusCode === 409);
    assert.equal(row.salary_payments.length, 2);
  } finally {
    client.$transaction = original.transaction;
    client.salaries.findFirst = original.salaryFindFirst;
  }
});
