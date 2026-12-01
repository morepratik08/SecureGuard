import { HttpError } from '../utils/http-error.js';
import { parseAccountId } from './account.validator.js';

const MONEY = /^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/;
const STATUSES = new Set(['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED']);
function invalid(message = 'Invalid invoice request.') { throw new HttpError(400, message); }
function date(value, label) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) invalid(`${label} must use YYYY-MM-DD.`);
  const result = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(result.getTime()) || result.toISOString().slice(0, 10) !== value) invalid(`${label} is invalid.`);
  return result;
}
function items(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 100) invalid('Invoice requires between 1 and 100 line items.');
  return value.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item) || Object.keys(item).some((key) => !['description', 'quantity', 'unit_price'].includes(key))) invalid('Invoice line item is invalid.');
    const description = typeof item.description === 'string' ? item.description.trim() : '';
    if (!description || description.length > 255) invalid('Line item description is required and must be at most 255 characters.');
    if (!Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > 4294967295) invalid('Line item quantity must be a positive whole number.');
    if (typeof item.unit_price !== 'string' || !MONEY.test(item.unit_price)) invalid('Line item unit price must be positive with at most two decimals.');
    const [whole, fraction = ''] = item.unit_price.split('.');
    if (BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0')) <= 0n) invalid('Line item unit price must be positive with at most two decimals.');
    return { description, quantity: item.quantity, unit_price: item.unit_price };
  });
}
export function validateInvoiceCreate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) invalid();
  if (Object.keys(body).some((key) => !['client_id', 'invoice_number', 'issue_date', 'due_date', 'items', 'status'].includes(key))) invalid('Unsupported invoice fields were supplied.');
  const clientId = parseAccountId(String(body.client_id ?? ''));
  if (!clientId) invalid('A valid client ID is required.');
  if (typeof body.invoice_number !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,49}$/.test(body.invoice_number.trim())) invalid('Invoice number is invalid.');
  const issueDate = date(body.issue_date, 'Issue date'); const dueDate = date(body.due_date, 'Due date');
  if (dueDate < issueDate) invalid('Due date must be on or after issue date.');
  if (body.status !== undefined && body.status !== 'DRAFT' && body.status !== 'ISSUED') invalid('New invoices may only be DRAFT or ISSUED.');
  return { client_id: clientId, invoice_number: body.invoice_number.trim(), issue_date: issueDate, due_date: dueDate, items: items(body.items), status: body.status ?? 'DRAFT' };
}
export function validateInvoiceUpdate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) invalid();
  const allowed = new Set(['due_date', 'items', 'status']);
  if (!Object.keys(body).length || Object.keys(body).some((key) => !allowed.has(key))) invalid('Only due date, line items, or status can be updated.');
  const input = {};
  if (Object.hasOwn(body, 'due_date')) input.due_date = date(body.due_date, 'Due date');
  if (Object.hasOwn(body, 'items')) input.items = items(body.items);
  if (Object.hasOwn(body, 'status')) {
    if (!STATUSES.has(body.status)) invalid('Invoice status is invalid.');
    input.status = body.status;
  }
  return input;
}
export function validateInvoiceListQuery(query = {}) {
  const allowed = new Set(['page', 'pageSize', 'search', 'status', 'client_id']);
  if (Object.keys(query).some((key) => !allowed.has(key))) invalid('Unsupported invoice filter.');
  const page = query.page === undefined ? 1 : Number(query.page); const pageSize = query.pageSize === undefined ? 20 : Number(query.pageSize);
  if (!Number.isSafeInteger(page) || page < 1 || page > 10001 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100 || (page - 1) * pageSize > 10000) invalid('Pagination is invalid.');
  const search = typeof query.search === 'string' ? query.search.trim() : '';
  if (search.length > 100) invalid('Invoice search must be at most 100 characters.');
  const status = query.status || undefined;
  if (status && !STATUSES.has(status)) invalid('Invoice status filter is invalid.');
  const client_id = query.client_id === undefined ? undefined : parseAccountId(String(query.client_id));
  if (query.client_id !== undefined && !client_id) invalid('A valid client ID is required.');
  return { page, pageSize, search, status, client_id };
}
export function parseInvoiceId(value) {
  const id = parseAccountId(String(value ?? ''));
  if (!id) invalid('A valid invoice ID is required.');
  return id;
}
