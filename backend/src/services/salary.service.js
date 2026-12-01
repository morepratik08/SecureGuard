import { Prisma } from '@prisma/client';
import prisma from '../config/prisma.js';
import { HttpError } from '../utils/http-error.js';
import { createUserNotifications, notifyGuard } from './notification.service.js';
import { parseSalaryId } from '../validators/salary.validator.js';

const ADMIN_ROLES = new Set(['SUPER_ADMIN', 'ADMIN']);
const MAX_MONEY = new Prisma.Decimal('9999999999.99');
const salaryInclude = {
  guards: { select: { id: true, employee_code: true, users: { select: { id: true, name: true } } } },
  salary_payments: { orderBy: [{ payment_date: 'desc' }, { id: 'desc' }] },
};

function decimal(value) { return value instanceof Prisma.Decimal ? value : new Prisma.Decimal(String(value ?? '0')); }
function money(value) { return decimal(value).toFixed(2); }
function decimalFits(value) { return value.greaterThanOrEqualTo(0) && value.lessThanOrEqualTo(MAX_MONEY); }
function dateOnly(value) { return value instanceof Date ? value.toISOString().slice(0, 10) : null; }
function iso(value) { return value instanceof Date ? value.toISOString() : null; }

export function calculateSalary({ baseSalary, overtimeAmount = '0.00', deductions = '0.00' }) {
  const base = decimal(baseSalary);
  const overtime = decimal(overtimeAmount);
  const deduction = decimal(deductions);
  if (!decimalFits(base) || !decimalFits(overtime) || !decimalFits(deduction)) throw new HttpError(400, 'Salary amounts are outside the supported range.');
  const gross = base.plus(overtime);
  const net = gross.minus(deduction);
  if (!decimalFits(gross) || net.isNegative()) throw new HttpError(400, 'Deductions cannot exceed gross salary and totals must fit the supported range.');
  return { base_salary: money(base), overtime_amount: money(overtime), deductions: money(deduction), gross_salary: money(gross), net_salary: money(net) };
}

function formatPayment(row) {
  return {
    id: row.id.toString(), amount: money(row.amount), payment_method: row.payment_method,
    transaction_reference: row.transaction_reference, payment_date: iso(row.payment_date),
    status: row.status ?? 'PENDING', created_at: iso(row.created_at),
  };
}

function formatSalary(row) {
  const payments = (row.salary_payments ?? []).map(formatPayment);
  const paid = payments.filter((payment) => payment.status === 'COMPLETED')
    .reduce((sum, payment) => sum.plus(payment.amount), new Prisma.Decimal('0.00'));
  const net = decimal(row.net_salary);
  return {
    id: row.id.toString(), salary_month: dateOnly(row.salary_month),
    base_salary: money(row.base_salary), overtime_amount: money(row.overtime_amount),
    deductions: money(row.deductions), gross_salary: money(row.gross_salary), net_salary: money(net),
    paid_amount: money(paid), outstanding_amount: money(Prisma.Decimal.max(net.minus(paid), 0)),
    status: row.status ?? 'DRAFT', created_at: iso(row.created_at),
    employee: { guard_id: row.guards.id.toString(), employee_code: row.guards.employee_code, user_id: row.guards.users.id.toString(), name: row.guards.users.name },
    payments,
  };
}

function assertReader(actor) {
  if (!ADMIN_ROLES.has(actor.role) && actor.role !== 'GUARD') throw new HttpError(403, 'You are not authorized to access salary information.');
}

function salaryScope(actor) {
  assertReader(actor);
  return ADMIN_ROLES.has(actor.role) ? {} : { guards: { is: { user_id: BigInt(actor.id) } } };
}

function mapUnique(error) {
  if (error?.code === 'P2002') throw new HttpError(409, 'A salary record already exists for this guard and month.');
  throw error;
}

export async function listSalaries(actor, filters) {
  const where = { AND: [
    salaryScope(actor),
    ...(filters.month ? [{ salary_month: filters.month }] : []),
    ...(filters.status ? [{ status: filters.status }] : []),
    ...(filters.search ? [{ guards: { is: { OR: [
      { employee_code: { contains: filters.search } },
      { users: { is: { name: { contains: filters.search } } } },
    ] } } }] : []),
  ] };
  const [rows, total] = await Promise.all([
    prisma.salaries.findMany({ where, orderBy: [{ salary_month: 'desc' }, { id: 'desc' }], skip: (filters.page - 1) * filters.pageSize, take: filters.pageSize, include: salaryInclude }),
    prisma.salaries.count({ where }),
  ]);
  return { salaries: rows.map(formatSalary), pagination: { page: filters.page, pageSize: filters.pageSize, total, totalPages: Math.ceil(total / filters.pageSize) } };
}

export async function getSalary(actor, value) {
  const id = parseSalaryId(value);
  const row = await prisma.salaries.findFirst({ where: { id, ...salaryScope(actor) }, include: salaryInclude });
  if (!row) throw new HttpError(404, 'Salary record not found.');
  return formatSalary(row);
}

export async function createSalary({ actor, input }) {
  if (!ADMIN_ROLES.has(actor.role)) throw new HttpError(403, 'Only administrators can create salary records.');
  try {
    const id = await prisma.$transaction(async (tx) => {
      const guard = await tx.guards.findUnique({ where: { id: input.guard_id }, select: { id: true, base_salary: true } });
      if (!guard) throw new HttpError(404, 'Guard not found.');
      const totals = calculateSalary({ baseSalary: guard.base_salary, overtimeAmount: input.overtime_amount, deductions: input.deductions });
      const row = await tx.salaries.create({ data: {
        guard_id: guard.id, salary_month: input.salary_month,
        base_salary: new Prisma.Decimal(totals.base_salary), overtime_amount: new Prisma.Decimal(totals.overtime_amount),
        deductions: new Prisma.Decimal(totals.deductions), gross_salary: new Prisma.Decimal(totals.gross_salary),
        net_salary: new Prisma.Decimal(totals.net_salary), status: 'DRAFT',
      }, select: { id: true } });
      await tx.audit_logs.create({ data: { user_id: BigInt(actor.id), action: 'SALARY_CREATED', entity_type: 'SALARY', entity_id: row.id, details: { guard_id: guard.id.toString(), salary_month: dateOnly(input.salary_month) } } });
      await notifyGuard(tx, guard.id, { title: 'Salary statement generated', message: 'A draft salary statement is available for your review.' });
      return row.id;
    });
    return getSalary(actor, id.toString());
  } catch (error) { mapUnique(error); }
}

export async function generatePayroll({ actor, month }) {
  if (!ADMIN_ROLES.has(actor.role)) throw new HttpError(403, 'Only administrators can generate payroll.');
  return prisma.$transaction(async (tx) => {
    const guards = await tx.guards.findMany({
      where: { employment_status: { in: ['ACTIVE', 'ON_LEAVE'] } },
      select: { id: true, base_salary: true },
      orderBy: { id: 'asc' },
    });
    const data = guards.map((guard) => {
      const totals = calculateSalary({ baseSalary: guard.base_salary });
      return {
        guard_id: guard.id, salary_month: month,
        base_salary: new Prisma.Decimal(totals.base_salary), overtime_amount: new Prisma.Decimal('0.00'),
        deductions: new Prisma.Decimal('0.00'), gross_salary: new Prisma.Decimal(totals.gross_salary),
        net_salary: new Prisma.Decimal(totals.net_salary), status: 'DRAFT',
      };
    });
    const existing = typeof tx.salaries.findMany === 'function' && data.length
      ? await tx.salaries.findMany({ where: { salary_month: month, guard_id: { in: data.map((item) => item.guard_id) } }, select: { guard_id: true } })
      : [];
    const existingGuardIds = new Set(existing.map((row) => row.guard_id.toString()));
    const inserted = data.length ? await tx.salaries.createMany({ data, skipDuplicates: true }) : { count: 0 };
    const skipped = data.length - inserted.count;
    const newlyGenerated = guards.filter((guard) => !existingGuardIds.has(guard.id.toString()));
    if (newlyGenerated.length && typeof tx.notifications?.createMany === 'function' && typeof tx.guards.findMany === 'function') {
      const recipients = await tx.guards.findMany({ where: { id: { in: newlyGenerated.map((guard) => guard.id) } }, select: { user_id: true } });
      await createUserNotifications(tx, recipients.map((row) => row.user_id), { title: 'Salary statements generated', message: 'A draft salary statement is available for the current payroll period.' });
    }
    await tx.audit_logs.create({ data: {
      user_id: BigInt(actor.id), action: 'PAYROLL_GENERATED', entity_type: 'PAYROLL', entity_id: null,
      details: { salary_month: dateOnly(month), created_count: inserted.count, skipped_count: skipped },
    } });
    return { month: dateOnly(month), eligible_guards: data.length, created: inserted.count, skipped };
  });
}

export async function updateSalary({ actor, salaryId, input }) {
  if (!ADMIN_ROLES.has(actor.role)) throw new HttpError(403, 'Only administrators can update salary records.');
  const id = parseSalaryId(salaryId);
  await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw`SELECT id, status, guard_id FROM salaries WHERE id = ${id} FOR UPDATE`;
    if (!rows[0]) throw new HttpError(404, 'Salary record not found.');
    if (rows[0].status !== 'DRAFT') throw new HttpError(409, 'Only draft salary records can be updated.');
    const existing = await tx.salaries.findUnique({ where: { id }, select: { base_salary: true, overtime_amount: true, deductions: true } });
    const data = { ...input };
    const totals = calculateSalary({
      baseSalary: existing.base_salary,
      overtimeAmount: input.overtime_amount ?? existing.overtime_amount,
      deductions: input.deductions ?? existing.deductions,
    });
    data.overtime_amount = new Prisma.Decimal(totals.overtime_amount);
    data.deductions = new Prisma.Decimal(totals.deductions);
    data.gross_salary = new Prisma.Decimal(totals.gross_salary);
    data.net_salary = new Prisma.Decimal(totals.net_salary);
    await tx.salaries.update({ where: { id }, data });
    await tx.audit_logs.create({ data: { user_id: BigInt(actor.id), action: 'SALARY_UPDATED', entity_type: 'SALARY', entity_id: id, details: { changed_fields: Object.keys(input).sort() } } });
  });
  return getSalary(actor, id.toString());
}

export async function approveSalary({ actor, salaryId }) {
  if (!ADMIN_ROLES.has(actor.role)) throw new HttpError(403, 'Only administrators can approve salary records.');
  const id = parseSalaryId(salaryId);
  await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw`SELECT id, status FROM salaries WHERE id = ${id} FOR UPDATE`;
    const row = rows[0];
    if (!row) throw new HttpError(404, 'Salary record not found.');
    if (row.status !== 'DRAFT') throw new HttpError(409, 'Only draft salary records can be approved.');
    await tx.salaries.update({ where: { id }, data: { status: 'APPROVED' } });
    await tx.audit_logs.create({ data: { user_id: BigInt(actor.id), action: 'SALARY_APPROVED', entity_type: 'SALARY', entity_id: id, details: {} } });
    await notifyGuard(tx, row.guard_id, { title: 'Salary approved', message: 'Your salary statement has been approved.' });
  });
  return getSalary(actor, id.toString());
}

export async function listSalaryPayments(actor, salaryId) {
  const salary = await getSalary(actor, salaryId);
  return { salary_id: salary.id, payments: salary.payments, paid_amount: salary.paid_amount, outstanding_amount: salary.outstanding_amount };
}

export async function recordSalaryPayment({ actor, salaryId, input }) {
  if (!ADMIN_ROLES.has(actor.role)) throw new HttpError(403, 'Only administrators can record salary payments.');
  const id = parseSalaryId(salaryId);
  await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw`SELECT id, net_salary, status, guard_id FROM salaries WHERE id = ${id} FOR UPDATE`;
    const salary = rows[0];
    if (!salary) throw new HttpError(404, 'Salary record not found.');
    if (!['APPROVED', 'PARTIALLY_PAID'].includes(salary.status)) throw new HttpError(409, 'Salary must be approved before a payment can be recorded.');
    if (input.transaction_reference) {
      const duplicate = await tx.salary_payments.findFirst({ where: { transaction_reference: input.transaction_reference }, select: { id: true } });
      if (duplicate) throw new HttpError(409, 'This transaction reference has already been recorded.');
    }
    const aggregate = await tx.salary_payments.aggregate({ where: { salary_id: id, status: 'COMPLETED' }, _sum: { amount: true } });
    const paid = decimal(aggregate._sum.amount);
    const amount = new Prisma.Decimal(input.amount);
    const outstanding = decimal(salary.net_salary).minus(paid);
    if (amount.greaterThan(outstanding)) throw new HttpError(409, 'Payment exceeds the outstanding salary balance.');
    const row = await tx.salary_payments.create({ data: {
      salary_id: id, amount, payment_method: input.payment_method,
      transaction_reference: input.transaction_reference, payment_date: input.payment_date, status: 'COMPLETED',
    }, select: { id: true } });
    const nextStatus = amount.equals(outstanding) ? 'PAID' : 'PARTIALLY_PAID';
    await tx.salaries.update({ where: { id }, data: { status: nextStatus } });
    await tx.audit_logs.create({ data: { user_id: BigInt(actor.id), action: 'SALARY_PAYMENT_RECORDED', entity_type: 'SALARY_PAYMENT', entity_id: row.id, details: { salary_id: id.toString(), payment_method: input.payment_method } } });
    await notifyGuard(tx, salary.guard_id, { title: 'Salary payment recorded', message: 'A payment was recorded for your salary statement.' });
    return row.id;
  });
  return getSalary(actor, id.toString());
}

export async function getPayrollSummary({ actor, month }) {
  if (!ADMIN_ROLES.has(actor.role)) throw new HttpError(403, 'Only administrators can access payroll reports.');
  const currentMonth = month ?? new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
  const rows = await prisma.salaries.findMany({ where: { salary_month: currentMonth }, include: salaryInclude, orderBy: { id: 'asc' } });
  const totals = rows.reduce((result, row) => {
    const net = decimal(row.net_salary);
    const paid = (row.salary_payments ?? []).filter((payment) => payment.status === 'COMPLETED')
      .reduce((sum, payment) => sum.plus(payment.amount), new Prisma.Decimal('0.00'));
    result.payroll = result.payroll.plus(net);
    result.paid = result.paid.plus(paid);
    result.pending = result.pending.plus(Prisma.Decimal.max(net.minus(paid), 0));
    result.byStatus[row.status ?? 'DRAFT'] += 1;
    result.employeeTotals.push({ employee_code: row.guards.employee_code, name: row.guards.users.name, net_salary: money(net), paid_amount: money(paid), status: row.status ?? 'DRAFT' });
    return result;
  }, { payroll: new Prisma.Decimal('0.00'), paid: new Prisma.Decimal('0.00'), pending: new Prisma.Decimal('0.00'), byStatus: { DRAFT: 0, APPROVED: 0, PARTIALLY_PAID: 0, PAID: 0 }, employeeTotals: [] });
  const year = currentMonth.getUTCFullYear();
  const firstMonth = new Date(Date.UTC(year, 0, 1));
  const nextYear = new Date(Date.UTC(year + 1, 0, 1));
  const trendRows = await prisma.salaries.findMany({ where: { salary_month: { gte: firstMonth, lt: nextYear } }, select: { salary_month: true, net_salary: true } });
  const trend = Array.from({ length: 12 }, (_, index) => ({ month: new Date(Date.UTC(year, index, 1)).toISOString().slice(0, 7), payroll: '0.00' }));
  for (const row of trendRows) {
    const index = row.salary_month.getUTCMonth();
    trend[index].payroll = money(decimal(trend[index].payroll).plus(row.net_salary));
  }
  return {
    month: dateOnly(currentMonth), total_salary_records: rows.length,
    total_payroll: money(totals.payroll), total_paid: money(totals.paid),
    pending_amount: money(totals.pending),
    status_counts: totals.byStatus, employee_totals: totals.employeeTotals, monthly_trend: trend,
  };
}
