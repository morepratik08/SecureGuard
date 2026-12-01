# Phase 8: Client invoicing and payments

## Features

- Admin invoice dashboard, paginated invoice list, create, detail, and controlled status updates.
- Client invoice portal and payment history. The server derives the client profile from the authenticated user and does not use a supplied client ID for client ownership.
- Invoice and line-item creation runs in a Prisma transaction and writes an audit entry in the same transaction.
- Subtotals use Prisma Decimal. `tax_amount` is set to zero; no tax, GST, discount, or late-fee policy is inferred.
- Razorpay order creation uses the current server-calculated outstanding balance. The browser receives only the publishable key ID and order details.
- Checkout verification validates the provider HMAC but leaves the payment pending. A correctly signed `payment.captured` webhook is the operation that marks the payment successful and updates invoice status.
- Webhook signatures use the exact raw request body. Unique `payment_webhook_events.event_id` provides idempotency.

## API endpoints

| Method | Endpoint | Roles | Purpose |
|---|---|---|---|
| GET | `/api/invoices` | SUPER_ADMIN, ADMIN, CLIENT | Search, filter, paginate (clients see only their organization) |
| GET | `/api/invoices/summary` | SUPER_ADMIN, ADMIN, CLIENT | Invoice totals scoped to client where applicable |
| POST | `/api/invoices` | SUPER_ADMIN, ADMIN | Create invoice and line items |
| GET | `/api/invoices/:invoiceId` | SUPER_ADMIN, ADMIN, CLIENT | Invoice details, items, amounts and payments |
| PATCH | `/api/invoices/:invoiceId` | SUPER_ADMIN, ADMIN | Update draft fields or permitted status transitions |
| GET | `/api/invoices/:invoiceId/payments` | SUPER_ADMIN, ADMIN, CLIENT | Scoped payment history for an invoice |
| GET | `/api/payments` | SUPER_ADMIN, ADMIN, CLIENT | Payment history (client-owned invoices only) |
| POST | `/api/payments/create-order` | CLIENT | Create Razorpay order from current outstanding balance |
| POST | `/api/payments/verify` | CLIENT | Verify checkout signature; mark payment pending webhook confirmation |
| POST | `/api/webhooks/razorpay` | Razorpay provider | Verify exact raw-body signature and process idempotently |

SUPERVISOR and GUARD have no billing access. Client invoice and payment queries are ownership-scoped in the services as well as protected at the routes.

## Invoice rules

- Required dates use `YYYY-MM-DD`; due date cannot precede issue date.
- Each invoice has 1–100 line items, descriptions up to 255 characters, positive integer quantities, and positive monetary values with at most two decimals.
- Line amounts are `quantity × unit_price`, subtotal is the sum of line amounts, tax is zero, and total equals subtotal.
- New invoices may be `DRAFT` or `ISSUED`. Only drafts can have line items or due dates edited. Admins can issue/cancel drafts and mark issued/partially paid invoices overdue; `PAID` and `PARTIALLY_PAID` are derived only from verified captured payments. Invoices with successful or pending payment cannot be cancelled.
- The schema has no invoice update timestamp/history relation. History is represented by audit log entries, not immutable invoice snapshots.

## Payment lifecycle and configuration

Configure `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` in the backend runtime environment. `.env.example` has placeholders only. Never put either secret in frontend configuration. Configure the provider webhook URL as `/api/webhooks/razorpay` and subscribe to `payment.captured` and `payment.failed`.

Order creation sends a server-calculated amount in INR paise. A pending order blocks another order for the same invoice. A valid checkout signature changes the stored record to `PENDING`; it does not mark the invoice paid. `payment.captured` is matched against the saved order and amount before it marks the payment `SUCCESS`. A duplicate event ID is acknowledged without repeating the business update. Failed signatures are rejected; failed provider events are recorded as failed.

If a verified captured payment would exceed the invoice balance, the webhook is marked processed and an audit entry `PAYMENT_REQUIRES_RECONCILIATION` is written; the payment remains pending for manual reconciliation. This avoids overstating collected funds but requires an operations process to resolve provider-side captures.

## Schema limitations and operational risks

- There is no unique constraint on `payments.transaction_id`. The service checks duplicate provider payment IDs while holding an invoice lock, which protects repeats for one invoice; the schema cannot guarantee global uniqueness across separate invoices under concurrent requests.
- `payment_webhook_events` stores event identity/type and processing timestamps but not the raw payload. Raw bodies are verified and processed in memory, not retained.
- The invoice schema has no dedicated change-history table or receipt document relation. Audit logs provide action history; receipts are not exposed.
- Order creation calls Razorpay while an invoice row lock/interactive transaction is held, bounded by a 10-second network timeout and 20-second transaction timeout. Provider or database failures can leave an unused external order; retry through the invoice screen after the stored attempt is failed/cleared operationally.
- Payment confirmation depends on configured webhooks. This implementation does not initiate a real payment in tests and was not validated against live Razorpay credentials.
- Refunds are not initiated by this module. `REFUNDED` is present in the database enum but no refund API or reconciliation workflow is implemented.

## Tests

- `npm test` runs stub/pure unit checks for input validation, decimal calculations, status transitions, payment input restrictions and exact-byte HMAC validation.
- `npm run test:integration:safety` verifies unsafe database URLs are rejected before app/Prisma imports.
- `npm run test:phase8:integration` uses only `SECUREGUARD_TEST_DATABASE_URL`; the shared bootstrap rejects all database names except exactly `secureguard_test` before importing Prisma. It uses synthetic fixture users and a mocked Razorpay order response, and cleans up only fixture IDs. It never calls the real provider.
- Do not set `SECUREGUARD_TEST_DATABASE_URL` to the normal `DATABASE_URL` or `secureguard_db`. The live suite requires existing Phase 8 tables and InnoDB; it performs no schema changes.

## Remaining production work

Configure Razorpay keys and webhook delivery in a secure deployment, monitor webhook retries and reconciliation cases, set API rate limits for order/verification endpoints, and add a database uniqueness constraint for provider transaction IDs in a separately reviewed schema change if global uniqueness is required. Validate payment capture/reconciliation in an authorized Razorpay test account before accepting real payments. No tax rules or receipt storage were invented.
