import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { Prisma } from '@prisma/client';
import prisma from '../config/prisma.js';
import { HttpError } from '../utils/http-error.js';
import { notifyAdmins, notifyClient } from './notification.service.js';

const ADMINS = new Set(['SUPER_ADMIN', 'ADMIN']);
const money = (value) => (value instanceof Prisma.Decimal ? value : new Prisma.Decimal(String(value))).toFixed(2);
function credentials() {
  const { RAZORPAY_KEY_ID: keyId, RAZORPAY_KEY_SECRET: keySecret, RAZORPAY_WEBHOOK_SECRET: webhookSecret } = process.env;
  return { keyId, keySecret, webhookSecret };
}
function digest(secret, data) { return createHmac('sha256', secret).update(data).digest(); }
function safeEqualHex(given, expected) {
  if (typeof given !== 'string' || !/^[a-fA-F0-9]{64}$/.test(given)) return false;
  const supplied = Buffer.from(given, 'hex');
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}
async function clientOwner(actor, tx = prisma) {
  if (ADMINS.has(actor.role)) return null;
  if (actor.role !== 'CLIENT') throw new HttpError(403, 'You are not authorized to access payments.');
  const client = await tx.clients.findUnique({ where: { user_id: BigInt(actor.id) }, select: { id: true, status: true, users: { select: { is_active: true } } } });
  if (!client || client.status !== 'ACTIVE' || client.users?.is_active !== true) throw new HttpError(403, 'Client billing access is unavailable.');
  return client.id;
}
function amountInMinorUnits(value) {
  const decimal = new Prisma.Decimal(value);
  const minor = decimal.mul(100);
  if (!minor.isInteger() || minor.greaterThan(Number.MAX_SAFE_INTEGER)) throw new HttpError(400, 'Payment amount exceeds the supported range.');
  return Number(minor.toFixed(0));
}
export async function createPaymentOrder({ actor, invoiceId }) {
  if (actor.role !== 'CLIENT') throw new HttpError(403, 'Only client accounts can initiate invoice payments.');
  const { keyId, keySecret } = credentials();
  if (!keyId || !keySecret) throw new HttpError(503, 'Online payments are not configured.');
  const owner = await clientOwner(actor);
  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${invoiceId} FOR UPDATE`;
    const invoice = await tx.invoices.findFirst({ where: { id: invoiceId, client_id: owner }, include: { payments: true } });
    if (!invoice) throw new HttpError(404, 'Invoice not found.');
    if (!['ISSUED', 'PARTIALLY_PAID', 'OVERDUE'].includes(invoice.status ?? 'DRAFT')) throw new HttpError(409, 'This invoice is not eligible for payment.');
    const succeeded = invoice.payments.filter((item) => item.status === 'SUCCESS').reduce((sum, item) => sum.plus(item.amount), new Prisma.Decimal(0));
    const outstanding = new Prisma.Decimal(invoice.total_amount).minus(succeeded);
    if (!outstanding.greaterThan(0)) throw new HttpError(409, 'This invoice has no outstanding balance.');
    const pendingOrder = invoice.payments.find((item) => ['CREATED', 'PENDING'].includes(item.status ?? 'CREATED'));
    if (pendingOrder) throw new HttpError(409, 'A payment attempt is already pending for this invoice.');
    const receipt = `sg${invoice.id.toString()}${randomUUID().replaceAll('-', '')}`.slice(0, 40);
    const response = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: { Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: amountInMinorUnits(outstanding), currency: 'INR', receipt }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new HttpError(502, 'Payment provider could not create an order.');
    const order = await response.json();
    if (typeof order.id !== 'string' || order.amount !== amountInMinorUnits(outstanding) || order.currency !== 'INR') throw new HttpError(502, 'Payment provider returned an invalid order.');
    const payment = await tx.payments.create({ data: { invoice_id: invoice.id, razorpay_order_id: order.id, amount: outstanding, status: 'CREATED' }, select: { id: true } });
    await tx.audit_logs.create({ data: { user_id: BigInt(actor.id), action: 'PAYMENT_ORDER_CREATED', entity_type: 'PAYMENT', entity_id: payment.id, details: { invoice_id: invoice.id.toString(), amount: money(outstanding) } } });
    return { key_id: keyId, order_id: order.id, amount: order.amount, currency: 'INR', payment_id: payment.id.toString() };
  }, { timeout: 20000 });
  return result;
}
export async function verifyPayment({ actor, input }) {
  if (actor.role !== 'CLIENT') throw new HttpError(403, 'Only client accounts can verify invoice payments.');
  const { keySecret } = credentials();
  if (!keySecret) throw new HttpError(503, 'Online payments are not configured.');
  const owner = await clientOwner(actor);
  if (!safeEqualHex(input.razorpay_signature, digest(keySecret, `${input.razorpay_order_id}|${input.razorpay_payment_id}`))) throw new HttpError(400, 'Payment signature is invalid.');
  const result = await prisma.$transaction(async (tx) => {
    const payment = await tx.payments.findUnique({ where: { razorpay_order_id: input.razorpay_order_id }, include: { invoices: true } });
    if (!payment || payment.invoices.client_id !== owner) throw new HttpError(404, 'Payment order not found.');
    await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${payment.invoice_id} FOR UPDATE`;
    const current = await tx.payments.findUnique({ where: { id: payment.id } });
    if (current.status === 'SUCCESS') return { payment_id: current.id.toString(), status: 'SUCCESS' };
    const duplicate = await tx.payments.findFirst({ where: { transaction_id: input.razorpay_payment_id, id: { not: current.id } }, select: { id: true } });
    if (duplicate) throw new HttpError(409, 'This payment has already been recorded.');
    await tx.payments.update({ where: { id: current.id }, data: { transaction_id: input.razorpay_payment_id, status: 'PENDING', payment_method: 'RAZORPAY' } });
    await tx.audit_logs.create({ data: { user_id: BigInt(actor.id), action: 'PAYMENT_SIGNATURE_VERIFIED', entity_type: 'PAYMENT', entity_id: current.id, details: { invoice_id: current.invoice_id.toString() } } });
    return { payment_id: current.id.toString(), status: 'PENDING' };
  });
  return result;
}
export async function listPayments(actor, { invoiceId } = {}) {
  const owner = await clientOwner(actor);
  const rows = await prisma.payments.findMany({
    where: { ...(invoiceId ? { invoice_id: invoiceId } : {}), ...(owner ? { invoices: { is: { client_id: owner } } } : {}) },
    include: { invoices: { select: { id: true, invoice_number: true, client_id: true } } }, orderBy: [{ created_at: 'desc' }, { id: 'desc' }], take: 200,
  });
  return { payments: rows.map((row) => ({ id: row.id.toString(), invoice_id: row.invoice_id.toString(), invoice_number: row.invoices.invoice_number, amount: money(row.amount), status: row.status ?? 'CREATED', payment_method: row.payment_method, paid_at: row.paid_at?.toISOString() ?? null, created_at: row.created_at?.toISOString() ?? null })) };
}

export function verifyRazorpayWebhookSignature(rawBody, signature, secret = credentials().webhookSecret) {
  return Boolean(secret && Buffer.isBuffer(rawBody) && safeEqualHex(signature, digest(secret, rawBody)));
}

async function applyCapturedPayment(tx, entity, actorId) {
  const orderId = entity?.order_id; const paymentId = entity?.id; const providerAmount = entity?.amount;
  if (typeof orderId !== 'string' || typeof paymentId !== 'string' || !Number.isSafeInteger(providerAmount)) return;
  const payment = await tx.payments.findUnique({ where: { razorpay_order_id: orderId }, include: { invoices: true } });
  if (!payment) return;
  await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${payment.invoice_id} FOR UPDATE`;
  const expectedMinor = amountInMinorUnits(payment.amount);
  if (providerAmount !== expectedMinor) throw new HttpError(400, 'Payment amount does not match its order.');
  if (payment.status === 'SUCCESS') return;
  const duplicate = await tx.payments.findFirst({ where: { transaction_id: paymentId, id: { not: payment.id } }, select: { id: true } });
  if (duplicate) throw new HttpError(409, 'Payment is already associated with another order.');
  await tx.payments.update({ where: { id: payment.id }, data: { transaction_id: paymentId, payment_method: 'RAZORPAY', status: 'SUCCESS', paid_at: new Date() } });
  const successful = await tx.payments.aggregate({ where: { invoice_id: payment.invoice_id, status: 'SUCCESS' }, _sum: { amount: true } });
  const paid = successful._sum.amount ?? new Prisma.Decimal(0);
  if (paid.plus(payment.amount).greaterThan(payment.invoices.total_amount)) {
    await tx.audit_logs.create({ data: { action: 'PAYMENT_REQUIRES_RECONCILIATION', entity_type: 'PAYMENT', entity_id: payment.id, details: { invoice_id: payment.invoice_id.toString(), reason: 'captured amount exceeds outstanding balance' } } });
    await notifyAdmins(tx, { title: 'Payment reconciliation required', message: 'A captured invoice payment requires administrator reconciliation.' });
    return;
  }
  const status = paid.greaterThanOrEqualTo(payment.invoices.total_amount) ? 'PAID' : 'PARTIALLY_PAID';
  await tx.invoices.update({ where: { id: payment.invoice_id }, data: { status } });
  await tx.audit_logs.create({ data: { user_id: actorId ? BigInt(actorId) : null, action: 'PAYMENT_SUCCEEDED', entity_type: 'PAYMENT', entity_id: payment.id, details: { invoice_id: payment.invoice_id.toString() } } });
  await notifyClient(tx, payment.invoices.client_id, { title: 'Invoice payment received', message: 'A payment for your invoice was successfully confirmed.' });
}
async function applyFailedPayment(tx, entity) {
  const orderId = entity?.order_id;
  if (typeof orderId !== 'string') return;
  const payment = await tx.payments.findUnique({ where: { razorpay_order_id: orderId } });
  if (!payment) return;
  await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${payment.invoice_id} FOR UPDATE`;
  const current = await tx.payments.findUnique({ where: { id: payment.id } });
  if (!current || current.status === 'SUCCESS') return;
  await tx.payments.update({ where: { id: current.id }, data: { status: 'FAILED', payment_method: 'RAZORPAY' } });
  await tx.audit_logs.create({ data: { action: 'PAYMENT_FAILED', entity_type: 'PAYMENT', entity_id: current.id, details: { invoice_id: current.invoice_id.toString() } } });
}
export async function processRazorpayWebhook({ eventId, rawBody, signature }) {
  const { webhookSecret } = credentials();
  if (!webhookSecret) throw new HttpError(503, 'Payment webhooks are not configured.');
  if (!verifyRazorpayWebhookSignature(rawBody, signature, webhookSecret)) throw new HttpError(400, 'Webhook signature is invalid.');
  let payload;
  try { payload = JSON.parse(rawBody.toString('utf8')); } catch { throw new HttpError(400, 'Webhook payload is invalid.'); }
  if (typeof eventId !== 'string' || !eventId || eventId.length > 150 || typeof payload.event !== 'string' || payload.event.length > 100) throw new HttpError(400, 'Webhook event is invalid.');
  try {
    await prisma.$transaction(async (tx) => {
      await tx.payment_webhook_events.create({ data: { event_id: eventId, event_type: payload.event, processed: false } });
      const entity = payload.payload?.payment?.entity;
      if (payload.event === 'payment.captured') await applyCapturedPayment(tx, entity, null);
      else if (payload.event === 'payment.failed') await applyFailedPayment(tx, entity);
      await tx.payment_webhook_events.update({ where: { event_id: eventId }, data: { processed: true, processed_at: new Date() } });
    });
    return { duplicate: false };
  } catch (error) {
    if (error?.code === 'P2002') return { duplicate: true };
    throw error;
  }
}
