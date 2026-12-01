import { createPaymentOrder, listPayments, processRazorpayWebhook, verifyPayment } from '../services/payment.service.js';
import { parseInvoiceId } from '../validators/invoice.validator.js';
import { validateCreateOrder, validatePaymentVerification } from '../validators/payment.validator.js';

export async function createPaymentOrderController(req, res) { res.status(201).json({ success: true, order: await createPaymentOrder({ actor: req.user, ...validateCreateOrder(req.body) }) }); }
export async function verifyPaymentController(req, res) { res.json({ success: true, payment: await verifyPayment({ actor: req.user, input: validatePaymentVerification(req.body) }) }); }
export async function listPaymentsController(req, res) { res.json({ success: true, ...(await listPayments(req.user)) }); }
export async function invoicePaymentsController(req, res) { res.json({ success: true, ...(await listPayments(req.user, { invoiceId: parseInvoiceId(req.params.invoiceId) })) }); }
export async function razorpayWebhookController(req, res) {
  const result = await processRazorpayWebhook({ eventId: req.get('x-razorpay-event-id'), rawBody: req.body, signature: req.get('x-razorpay-signature') });
  res.status(200).json({ success: true, received: true, duplicate: result.duplicate });
}
