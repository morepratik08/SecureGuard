import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { calculateInvoiceTotals, canTransitionInvoice } from '../src/services/invoice.service.js';
import { verifyRazorpayWebhookSignature } from '../src/services/payment.service.js';
import { validateCreateOrder, validatePaymentVerification } from '../src/validators/payment.validator.js';
import { parseInvoiceId, validateInvoiceCreate, validateInvoiceListQuery, validateInvoiceUpdate } from '../src/validators/invoice.validator.js';

test('invoice validators constrain fields, IDs, dates, amounts, and quantity', () => {
  const input = validateInvoiceCreate({ client_id: '41', invoice_number: 'INV-2026-01', issue_date: '2026-01-01', due_date: '2026-01-31', items: [{ description: 'Security coverage', quantity: 3, unit_price: '1250.25' }] });
  assert.equal(input.client_id, 41n);
  assert.equal(input.status, 'DRAFT');
  assert.throws(() => validateInvoiceCreate({ ...input, issue_date: '2026-02-01' }), (error) => error.statusCode === 400);
  assert.throws(() => validateInvoiceCreate({ ...input, items: [{ description: 'x', quantity: 1.5, unit_price: '1.00' }] }), (error) => error.statusCode === 400);
  assert.throws(() => validateInvoiceUpdate({ status: 'PAID', client_id: '1' }), (error) => error.statusCode === 400);
  assert.equal(validateInvoiceListQuery({ status: 'ISSUED', page: '2' }).page, 2);
  assert.throws(() => validateInvoiceListQuery({ ignored: '1' }), (error) => error.statusCode === 400);
  assert.equal(parseInvoiceId('9223372036854775807'), 9223372036854775807n);
  assert.throws(() => parseInvoiceId('0'), (error) => error.statusCode === 400);
});

test('invoice calculations use Prisma Decimal exactly and do not add tax', () => {
  const result = calculateInvoiceTotals([
    { description: 'one', quantity: 3, unit_price: '0.10' },
    { description: 'two', quantity: 2, unit_price: '0.20' },
  ]);
  assert.equal(result.subtotal.toFixed(2), '0.70');
  assert.equal(result.total.toFixed(2), '0.70');
  assert.equal(result.items[0].amount.toFixed(2), '0.30');
});

test('invoice status transitions follow explicit allowed edges', () => {
  assert.equal(canTransitionInvoice('DRAFT', 'ISSUED'), true);
  assert.equal(canTransitionInvoice('DRAFT', 'CANCELLED'), true);
  assert.equal(canTransitionInvoice('ISSUED', 'PAID'), false);
  assert.equal(canTransitionInvoice('OVERDUE', 'PAID'), false);
  assert.equal(canTransitionInvoice('PAID', 'ISSUED'), false);
});

test('payment inputs exclude client controlled amounts and malformed signatures', () => {
  assert.deepEqual(validateCreateOrder({ invoice_id: '99' }), { invoice_id: 99n });
  assert.throws(() => validateCreateOrder({ invoice_id: '99', amount: '1.00' }), (error) => error.statusCode === 400);
  assert.equal(validatePaymentVerification({ razorpay_order_id: 'order_abc', razorpay_payment_id: 'pay_abc', razorpay_signature: 'a'.repeat(64) }).razorpay_order_id, 'order_abc');
  assert.throws(() => validatePaymentVerification({ razorpay_order_id: 'order_abc', razorpay_payment_id: 'pay_abc', razorpay_signature: 'bad' }), (error) => error.statusCode === 400);
});

test('webhook HMAC validates exact request bytes and rejects altered payloads', () => {
  const raw = Buffer.from('{ "event":"payment.captured" }');
  const secret = 'test-webhook-secret';
  const signature = createHmac('sha256', secret).update(raw).digest('hex');
  assert.equal(verifyRazorpayWebhookSignature(raw, signature, secret), true);
  assert.equal(verifyRazorpayWebhookSignature(Buffer.from('{"event":"payment.captured"}'), signature, secret), false);
  assert.equal(verifyRazorpayWebhookSignature(raw, 'not-a-signature', secret), false);
});
