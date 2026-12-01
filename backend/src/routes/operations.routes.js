import { Router } from 'express';
import prisma from '../config/prisma.js';
import { randomUUID } from 'node:crypto';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';
import { attendanceDashboard } from '../services/attendance.service.js';
import { incidentSummary } from '../services/incident.service.js';
import { parseAccountId } from '../validators/account.validator.js';
import { HttpError } from '../utils/http-error.js';

const router = Router();
const admins = authorizeRoles('SUPER_ADMIN', 'ADMIN');
const payrollReaders = authorizeRoles('SUPER_ADMIN', 'ADMIN', 'GUARD');

function money(value) {
  if (typeof value !== 'string' || !/^\d{1,10}(\.\d{1,2})?$/.test(value)) {
    throw new HttpError(400, 'Amounts must be nonnegative with up to two decimal places.');
  }
  const [whole, fraction = ''] = value.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

function decimal(cents) {
  return (cents / 100).toFixed(2);
}

router.get('/invoices', authenticate, authorizeRoles('SUPER_ADMIN', 'ADMIN', 'CLIENT'), async (req, res) => {
  const where = req.user.role === 'CLIENT'
    ? { clients: { user_id: BigInt(req.user.id) }, status: { not: 'DRAFT' } }
    : {};
  const page = Number(req.query.page ?? 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 1000000) throw new HttpError(400, 'Invalid page.');
  const rows = await prisma.invoices.findMany({
    where, orderBy: [{ issue_date: 'desc' }, { id: 'desc' }], skip: (page - 1) * 25, take: 26,
    include: {
      clients: { select: { company_name: true } },
      invoice_items: { select: { description: true, quantity: true, unit_price: true, amount: true } },
    },
  });
  res.json({ hasMore: rows.length > 25, invoices: rows.slice(0, 25).map(({ id, client_id, ...row }) => ({
    ...row, id: String(id), client_id: String(client_id),
  })) });
});

function invoiceDate(value) {
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) {
    throw new HttpError(400, 'Enter a valid invoice date.');
  }
  const date = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== value) {
    throw new HttpError(400, 'Enter a valid invoice date.');
  }
  return date;
}

router.post('/invoices', authenticate, admins, async (req, res) => {
  const clientId = parseAccountId(req.body?.clientId);
  const { items, issueDate, dueDate, tax = '0' } = req.body ?? {};
  if (!clientId || !Array.isArray(items) || !items.length || items.length > 50) {
    throw new HttpError(400, 'Enter a client ID and between one and 50 invoice items.');
  }
  const issue = invoiceDate(issueDate);
  const due = invoiceDate(dueDate);
  if (due < issue) throw new HttpError(400, 'The due date must be on or after the issue date.');
  let subtotal = 0;
  const lines = items.map((item) => {
    const description = typeof item?.description === 'string' ? item.description.trim() : '';
    const quantity = item?.quantity;
    if (!description || description.length > 255 || !Number.isInteger(quantity) || quantity < 1 || quantity > 100000) {
      throw new HttpError(400, 'Each item needs a description and a valid quantity.');
    }
    const unit = money(item.unitPrice);
    if (unit > Math.floor(999999999999 / quantity)) throw new HttpError(400, 'Invoice amount is out of range.');
    const amount = unit * quantity;
    subtotal += amount;
    return { description, quantity, unit_price: decimal(unit), amount: decimal(amount) };
  });
  const taxAmount = money(tax);
  if (subtotal + taxAmount > 999999999999) throw new HttpError(400, 'Invoice total is out of range.');
  try {
    await prisma.invoices.create({ data: {
      client_id: clientId, invoice_number: 'INV-' + randomUUID(), issue_date: issue, due_date: due,
      subtotal: decimal(subtotal), tax_amount: decimal(taxAmount), total_amount: decimal(subtotal + taxAmount),
      status: 'DRAFT', invoice_items: { create: lines },
    } });
  } catch (error) {
    if (error.code === 'P2003') throw new HttpError(404, 'Client not found.');
    throw error;
  }
  res.status(201).json({ success: true });
});

router.patch('/invoices/:id/issue', authenticate, admins, async (req, res) => {
  const id = parseAccountId(req.params.id);
  if (!id) throw new HttpError(400, 'Invalid invoice ID.');
  const result = await prisma.invoices.updateMany({ where: { id, status: 'DRAFT' }, data: { status: 'ISSUED' } });
  if (!result.count) throw new HttpError(409, 'Only draft invoices can be issued.');
  res.json({ success: true });
});

router.get('/reports', authenticate, authorizeRoles('SUPER_ADMIN', 'ADMIN', 'SUPERVISOR', 'CLIENT'), async (req, res) => {
  const [attendance, incidents] = await Promise.all([
    req.user.role === 'CLIENT' ? null : attendanceDashboard(req.user),
    incidentSummary(req.user),
  ]);
  res.json({ attendance, incidents });
});

router.get('/payroll', authenticate, payrollReaders, async (req, res) => {
  const where = req.user.role === 'GUARD' ? { guards: { user_id: BigInt(req.user.id) }, status: { not: 'DRAFT' } } : {};
  const page = Number(req.query.page ?? 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 1000000) throw new HttpError(400, 'Invalid page.');
  const rows = await prisma.salaries.findMany({
    where, orderBy: [{ salary_month: 'desc' }, { id: 'desc' }], skip: (page - 1) * 25, take: 26,
    include: { guards: { select: { employee_code: true } }, salary_payments: { select: { amount: true, payment_method: true, payment_date: true, status: true } } },
  });
  res.json({ hasMore: rows.length > 25, salaries: rows.slice(0, 25).map(({ id, guard_id, ...row }) => ({
    ...row, id: String(id), guard_id: String(guard_id),
  })) });
});

router.post('/payroll', authenticate, admins, async (req, res) => {
  const employeeCode = req.body?.employeeCode;
  const month = req.body?.month;
  if (typeof employeeCode !== 'string' || !employeeCode.trim() || employeeCode.length > 30
    || typeof month !== 'string' || !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)) {
    throw new HttpError(400, 'Enter a valid guard employee code and salary month.');
  }
  const overtime = money(req.body.overtime ?? '0');
  const deductions = money(req.body.deductions ?? '0');
  const guard = await prisma.guards.findUnique({
    where: { employee_code: employeeCode.trim() }, select: { id: true, base_salary: true },
  });
  if (!guard) throw new HttpError(404, 'Guard not found.');
  const gross = money(guard.base_salary.toFixed(2)) + overtime;
  if (gross > 999999999999 || deductions > gross) throw new HttpError(400, 'Salary total is out of range.');
  try {
    await prisma.salaries.create({ data: {
      guard_id: guard.id, salary_month: new Date(month + '-01T00:00:00Z'), base_salary: guard.base_salary,
      overtime_amount: decimal(overtime), deductions: decimal(deductions), gross_salary: decimal(gross),
      net_salary: decimal(gross - deductions), status: 'DRAFT',
    } });
  } catch (error) {
    if (error.code === 'P2002') throw new HttpError(409, 'A salary already exists for this guard and month.');
    throw error;
  }
  res.status(201).json({ success: true });
});

router.patch('/payroll/:id', authenticate, admins, async (req, res) => {
  const id = parseAccountId(req.params.id);
  const action = req.body?.action;
  if (!id || !['approve', 'record-payment'].includes(action)) throw new HttpError(400, 'Invalid payroll action.');
  const method = req.body.method;
  if (action === 'record-payment' && !['BANK_TRANSFER', 'UPI', 'CASH', 'OTHER'].includes(method)) {
    throw new HttpError(400, 'Select a payment method.');
  }
  await prisma.$transaction(async (tx) => {
    const expected = action === 'approve' ? 'DRAFT' : 'APPROVED';
    const updated = await tx.salaries.updateMany({ where: { id, status: expected }, data: { status: action === 'approve' ? 'APPROVED' : 'PAID' } });
    if (!updated.count) throw new HttpError(409, 'The salary is unavailable for this action.');
    if (action === 'record-payment') {
      const salary = await tx.salaries.findUniqueOrThrow({ where: { id } });
      await tx.salary_payments.create({ data: {
        salary_id: id, amount: salary.net_salary, payment_method: method, payment_date: new Date(), status: 'COMPLETED',
      } });
    }
  });
  res.json({ success: true });
});

export default router;
