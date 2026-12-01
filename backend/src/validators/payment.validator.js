import { HttpError } from '../utils/http-error.js';
import { parseInvoiceId } from './invoice.validator.js';

export function validateCreateOrder(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 1 || !Object.hasOwn(body, 'invoice_id')) throw new HttpError(400, 'A valid invoice ID is required.');
  return { invoice_id: parseInvoiceId(body.invoice_id) };
}
export function validatePaymentVerification(body) {
  const allowed = new Set(['razorpay_order_id', 'razorpay_payment_id', 'razorpay_signature']);
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some((key) => !allowed.has(key))) throw new HttpError(400, 'Invalid payment verification request.');
  for (const key of ['razorpay_order_id', 'razorpay_payment_id']) if (typeof body[key] !== 'string' || !/^[A-Za-z0-9_\-]{1,150}$/.test(body[key])) throw new HttpError(400, 'Invalid payment verification request.');
  if (typeof body.razorpay_signature !== 'string' || !/^[a-fA-F0-9]{64}$/.test(body.razorpay_signature)) throw new HttpError(400, 'Invalid payment verification request.');
  return { ...body };
}
