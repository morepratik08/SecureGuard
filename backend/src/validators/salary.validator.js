import { HttpError } from '../utils/http-error.js';
import { parseAccountId } from './account.validator.js';

const PAYMENT_METHODS = new Set(['BANK_TRANSFER', 'UPI', 'CASH', 'OTHER']);
const MONEY = /^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/;

function invalid(message = 'Invalid salary request.') { throw new HttpError(400, message); }
function object(value) { if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(); }
function salaryMonth(value) {
  if (typeof value !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value) || Number(value.slice(0, 4)) < 1000) invalid('Payroll month must use YYYY-MM with a supported year.');
  const result = new Date(`${value}-01T00:00:00.000Z`);
  if (Number.isNaN(result.getTime())) invalid('Payroll month is invalid.');
  return result;
}
function amount(value, label, { positive = false } = {}) {
  if (typeof value !== 'string' || !MONEY.test(value) || (positive && Number(value) <= 0)) invalid(`${label} must be a non-negative amount with at most two decimal places.`);
  return value;
}
function profileId(value) {
  const id = parseAccountId(String(value ?? ''));
  if (!id) invalid('A valid guard ID is required.');
  return id;
}

export function validateSalaryListQuery(query = {}) {
  const allowed = new Set(['month', 'status', 'search', 'page', 'pageSize']);
  if (Object.keys(query).some((key) => !allowed.has(key))) invalid('Unsupported salary filter.');
  const month = query.month === undefined ? undefined : salaryMonth(query.month);
  const status = query.status || undefined;
  if (status && !['DRAFT', 'APPROVED', 'PARTIALLY_PAID', 'PAID'].includes(status)) invalid('Salary status filter is invalid.');
  const search = typeof query.search === 'string' ? query.search.trim() : '';
  if (search.length > 100) invalid('Salary search must be at most 100 characters.');
  const page = query.page === undefined ? 1 : Number(query.page);
  const pageSize = query.pageSize === undefined ? 20 : Number(query.pageSize);
  if (!Number.isSafeInteger(page) || page < 1 || page > 10001 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100 || (page - 1) * pageSize > 10000) invalid('Pagination is invalid.');
  return { month, status, search, page, pageSize };
}

export function validateSalaryCreate(body) {
  object(body);
  const allowed = new Set(['guard_id', 'salary_month', 'overtime_amount', 'deductions']);
  if (Object.keys(body).some((key) => !allowed.has(key))) invalid('Unsupported salary fields were supplied.');
  return {
    guard_id: profileId(body.guard_id),
    salary_month: salaryMonth(body.salary_month),
    overtime_amount: body.overtime_amount === undefined ? '0.00' : amount(body.overtime_amount, 'Overtime'),
    deductions: body.deductions === undefined ? '0.00' : amount(body.deductions, 'Deductions'),
  };
}

export function validateSalaryUpdate(body) {
  object(body);
  const keys = Object.keys(body);
  const allowed = new Set(['overtime_amount', 'deductions']);
  if (!keys.length || keys.some((key) => !allowed.has(key))) invalid('Only overtime and deductions can be changed on a draft salary.');
  return Object.fromEntries(keys.map((key) => [key, amount(body[key], key === 'deductions' ? 'Deductions' : 'Overtime')]));
}

export function validatePayrollGenerate(body) {
  object(body);
  if (Object.keys(body).some((key) => key !== 'month')) invalid('Only the payroll month may be supplied.');
  return { month: salaryMonth(body.month) };
}

export function validateSalaryPayment(body) {
  object(body);
  const allowed = new Set(['amount', 'payment_method', 'transaction_reference', 'payment_date']);
  if (Object.keys(body).some((key) => !allowed.has(key))) invalid('Unsupported payment fields were supplied.');
  const paymentMethod = body.payment_method;
  if (!PAYMENT_METHODS.has(paymentMethod)) invalid('Payment method is invalid.');
  let paymentDate = new Date();
  if (body.payment_date !== undefined) {
    if (typeof body.payment_date !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.test(body.payment_date)) invalid('Payment date must be an ISO date-time with a timezone.');
    paymentDate = new Date(body.payment_date);
    if (Number.isNaN(paymentDate.getTime())) invalid('Payment date is invalid.');
  }
  let reference = null;
  if (body.transaction_reference !== undefined && body.transaction_reference !== null) {
    if (typeof body.transaction_reference !== 'string' || body.transaction_reference.trim().length > 150) invalid('Transaction reference is invalid.');
    reference = body.transaction_reference.trim() || null;
  }
  return { amount: amount(body.amount, 'Payment amount', { positive: true }), payment_method: paymentMethod, transaction_reference: reference, payment_date: paymentDate };
}

export function parseSalaryId(value) {
  const id = parseAccountId(String(value ?? ''));
  if (!id) invalid('A valid salary ID is required.');
  return id;
}
