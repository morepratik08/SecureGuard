import { Prisma } from '@prisma/client';
import prisma from '../config/prisma.js';
import { HttpError } from '../utils/http-error.js';
import { notifyClient } from './notification.service.js';

const ADMIN = new Set(['SUPER_ADMIN', 'ADMIN']);
const invoiceInclude = { invoice_items: { orderBy: { id: 'asc' } }, payments: { orderBy: [{ created_at: 'desc' }, { id: 'desc' }] }, clients: { select: { id: true, company_name: true, user_id: true } } };
const D0 = new Prisma.Decimal('0.00');
function money(value) { return (value instanceof Prisma.Decimal ? value : new Prisma.Decimal(String(value ?? '0'))).toFixed(2); }
function dateOnly(value) { return value instanceof Date ? value.toISOString().slice(0, 10) : null; }
function balance(row) {
  const paid = (row.payments ?? []).filter((payment) => payment.status === 'SUCCESS').reduce((sum, payment) => sum.plus(payment.amount), D0);
  const total = new Prisma.Decimal(row.total_amount);
  return { paid: Prisma.Decimal.min(paid, total), outstanding: Prisma.Decimal.max(total.minus(paid), D0) };
}
function formatInvoice(row) {
  const { paid, outstanding } = balance(row);
  return {
    id: row.id.toString(), invoice_number: row.invoice_number, issue_date: dateOnly(row.issue_date), due_date: dateOnly(row.due_date),
    subtotal: money(row.subtotal), tax_amount: money(row.tax_amount ?? D0), total_amount: money(row.total_amount), paid_amount: money(paid), outstanding_amount: money(outstanding),
    status: row.status ?? 'DRAFT', created_at: row.created_at?.toISOString() ?? null,
    client: { id: row.clients.id.toString(), company_name: row.clients.company_name },
    items: (row.invoice_items ?? []).map((item) => ({ id: item.id.toString(), description: item.description, quantity: item.quantity, unit_price: money(item.unit_price), amount: money(item.amount) })),
    payments: (row.payments ?? []).map((payment) => ({ id: payment.id.toString(), amount: money(payment.amount), payment_method: payment.payment_method, status: payment.status ?? 'CREATED', paid_at: payment.paid_at?.toISOString() ?? null, created_at: payment.created_at?.toISOString() ?? null })),
  };
}
async function clientScope(actor, tx = prisma) {
  if (actor.role !== 'CLIENT') return null;
  const client = await tx.clients.findUnique({ where: { user_id: BigInt(actor.id) }, select: { id: true, status: true, users: { select: { is_active: true } } } });
  if (!client || client.status !== 'ACTIVE' || client.users?.is_active !== true) throw new HttpError(403, 'Client billing access is unavailable.');
  return client.id;
}
function assertBillingReader(actor) {
  if (!ADMIN.has(actor.role) && actor.role !== 'CLIENT') throw new HttpError(403, 'You are not authorized to access billing information.');
}
function invoiceWhere(actor, filters, owner) {
  return { AND: [
    ...(owner ? [{ client_id: owner }] : []),
    ...(filters.client_id && ADMIN.has(actor.role) ? [{ client_id: filters.client_id }] : []),
    ...(filters.status ? [{ status: filters.status }] : []),
    ...(filters.search ? [{ OR: [{ invoice_number: { contains: filters.search } }, { clients: { is: { company_name: { contains: filters.search } } } }] }] : []),
  ] };
}
export async function listInvoices(actor, filters) {
  assertBillingReader(actor);
  const owner = await clientScope(actor);
  const where = invoiceWhere(actor, filters, owner);
  const [rows, total] = await Promise.all([
    prisma.invoices.findMany({ where, include: invoiceInclude, orderBy: [{ issue_date: 'desc' }, { id: 'desc' }], skip: (filters.page - 1) * filters.pageSize, take: filters.pageSize }),
    prisma.invoices.count({ where }),
  ]);
  return { invoices: rows.map(formatInvoice), pagination: { page: filters.page, pageSize: filters.pageSize, total, totalPages: Math.ceil(total / filters.pageSize) } };
}
export async function getInvoice(actor, invoiceId) {
  assertBillingReader(actor);
  const owner = await clientScope(actor);
  const row = await prisma.invoices.findFirst({ where: { id: invoiceId, ...(owner ? { client_id: owner } : {}) }, include: invoiceInclude });
  if (!row) throw new HttpError(404, 'Invoice not found.');
  return formatInvoice(row);
}
export async function getInvoiceSummary(actor) {
  assertBillingReader(actor);
  const owner = await clientScope(actor);
  const rows = await prisma.invoices.findMany({ where: owner ? { client_id: owner } : {}, select: { id: true, status: true, total_amount: true, payments: { select: { amount: true, status: true } } } });
  return rows.reduce((sum, row) => {
    const amounts = balance(row);
    sum.count += 1; sum.total = sum.total.plus(row.total_amount); sum.paid = sum.paid.plus(amounts.paid); sum.outstanding = sum.outstanding.plus(amounts.outstanding);
    if (row.status === 'OVERDUE') sum.overdue += 1;
    return sum;
  }, { count: 0, overdue: 0, total: D0, paid: D0, outstanding: D0 });
}
export function calculateInvoiceTotals(itemsInput) {
  const items = itemsInput.map((item) => {
    const amount = new Prisma.Decimal(item.unit_price).mul(item.quantity).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    if (amount.greaterThan('9999999999.99')) throw new HttpError(400, 'Invoice line total exceeds the supported amount.');
    return { description: item.description, quantity: item.quantity, unit_price: new Prisma.Decimal(item.unit_price), amount };
  });
  const subtotal = items.reduce((sum, item) => sum.plus(item.amount), D0);
  if (subtotal.greaterThan('9999999999.99')) throw new HttpError(400, 'Invoice total exceeds the supported amount.');
  return { items, subtotal, total: subtotal };
}
export function canTransitionInvoice(from, to) { return Boolean(transitions[from]?.has(to)); }
function unique(error) {
  if (error?.code === 'P2002') throw new HttpError(409, 'An invoice with this invoice number already exists.');
  throw error;
}
export async function createInvoice({ actor, input }) {
  if (!ADMIN.has(actor.role)) throw new HttpError(403, 'Only administrators can create invoices.');
  const totals = calculateInvoiceTotals(input.items);
  try {
    const id = await prisma.$transaction(async (tx) => {
      const client = await tx.clients.findUnique({ where: { id: input.client_id }, include: { users: { select: { is_active: true } } } });
      if (!client || client.status !== 'ACTIVE' || client.users?.is_active !== true) throw new HttpError(400, 'The selected client is not active.');
      const row = await tx.invoices.create({ data: {
        client_id: client.id, invoice_number: input.invoice_number, issue_date: input.issue_date, due_date: input.due_date,
        subtotal: totals.subtotal, tax_amount: D0, total_amount: totals.total, status: input.status,
        invoice_items: { create: totals.items },
      }, select: { id: true } });
      await tx.audit_logs.create({ data: { user_id: BigInt(actor.id), action: 'INVOICE_CREATED', entity_type: 'INVOICE', entity_id: row.id, details: { invoice_number: input.invoice_number, item_count: totals.items.length } } });
      await notifyClient(tx, client.id, { title: 'New invoice', message: 'A new invoice was created for your organization.' });
      return row.id;
    });
    return getInvoice(actor, id);
  } catch (error) { unique(error); }
}
// PAID and PARTIALLY_PAID are payment-derived states and can only be set by verified provider events.
const transitions = { DRAFT: new Set(['ISSUED', 'CANCELLED']), ISSUED: new Set(['OVERDUE', 'CANCELLED']), PARTIALLY_PAID: new Set(['OVERDUE']), OVERDUE: new Set(), PAID: new Set(), CANCELLED: new Set() };
export async function updateInvoice({ actor, invoiceId, input }) {
  if (!ADMIN.has(actor.role)) throw new HttpError(403, 'Only administrators can update invoices.');
  try {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${invoiceId} FOR UPDATE`;
      const row = await tx.invoices.findUnique({ where: { id: invoiceId }, include: { invoice_items: true, payments: true } });
      if (!row) throw new HttpError(404, 'Invoice not found.');
      if (row.status !== 'DRAFT' && (input.items || input.due_date)) throw new HttpError(409, 'Only draft invoices can change line items or due date.');
      if (input.due_date && input.due_date < row.issue_date) throw new HttpError(400, 'Due date must be on or after issue date.');
      const { outstanding } = balance(row);
      if (input.status && input.status !== row.status && !canTransitionInvoice(row.status ?? 'DRAFT', input.status)) throw new HttpError(409, 'This invoice status transition is not allowed.');
      if (input.status === 'CANCELLED' && outstanding.lessThan(new Prisma.Decimal(row.total_amount))) throw new HttpError(409, 'An invoice with successful payments cannot be cancelled.');
      if (input.status === 'CANCELLED' && row.payments.some((payment) => ['CREATED', 'PENDING'].includes(payment.status ?? 'CREATED'))) throw new HttpError(409, 'An invoice with a pending payment attempt cannot be cancelled.');
      const data = {};
      if (input.status) data.status = input.status;
      if (input.due_date) data.due_date = input.due_date;
      if (input.items) {
        const totals = calculateInvoiceTotals(input.items);
        await tx.invoice_items.deleteMany({ where: { invoice_id: row.id } });
        await tx.invoice_items.createMany({ data: totals.items.map((item) => ({ ...item, invoice_id: row.id })) });
        data.subtotal = totals.subtotal; data.total_amount = totals.total;
      }
      await tx.invoices.update({ where: { id: row.id }, data });
      await tx.audit_logs.create({ data: { user_id: BigInt(actor.id), action: input.status === 'CANCELLED' ? 'INVOICE_CANCELLED' : 'INVOICE_UPDATED', entity_type: 'INVOICE', entity_id: row.id, details: { changed_fields: Object.keys(input).sort() } } });
      if (input.status) await notifyClient(tx, row.client_id, { title: 'Invoice status updated', message: `An invoice status changed to ${input.status.toLowerCase()}.` });
    });
  } catch (error) { unique(error); }
  return getInvoice(actor, invoiceId);
}
export async function listInvoicePayments(actor, invoiceId) {
  const invoice = await getInvoice(actor, invoiceId);
  return { invoice_id: invoice.id, payments: invoice.payments };
}
