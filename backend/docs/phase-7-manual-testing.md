# SecureGuard Phase 7: Payroll and Salary Manual Testing

## Schema support and calculation assumptions

The existing `salaries` table stores one monthly payroll statement per guard. Its unique `(guard_id, salary_month)` key prevents a second row for the same guard and month. Salary rows snapshot `base_salary`, `overtime_amount`, `deductions`, `gross_salary`, `net_salary`, and `status`.

Calculations use decimal arithmetic and the following formulas:

```text
gross_salary = base_salary + overtime_amount
net_salary   = gross_salary - deductions
outstanding  = net_salary - sum(completed salary payments)
```

Example: base salary ₹25,000.00 + overtime ₹1,200.25 = gross ₹26,200.25. After ₹300.10 deductions, net salary is ₹25,900.15.

Payroll generation includes guards whose current employment status is `ACTIVE` or `ON_LEAVE`. It snapshots their current profile base salary and creates a `DRAFT` statement. Since the schema has no employment-status effective dates, historical eligibility is not reconstructed. Attendance adjustments, approved-leave deductions, allowances, taxes, PF, ESI, and professional tax are not calculated: the schema has no fields or approved rules for them. Overtime and deductions default to zero and administrators may edit them only while a statement is in `DRAFT`.

The payment table supports multiple rows per salary, decimal amounts, payment date, a supported manual payment method, an optional transaction reference, and `PENDING`/`COMPLETED`/`FAILED` status. The endpoint records a manually processed payment as `COMPLETED`. The service locks the salary row and checks completed payments before recording another amount, so concurrent payments for one salary cannot exceed its balance. A repeated transaction reference is rejected by an application query, but the existing schema has no unique constraint on that reference; concurrent use of the same reference against different salary rows cannot be guaranteed against without a schema constraint.

There is no payroll batch table, explicit allowance field, payslip document/PDF, or payment idempotency key. The salary statement endpoint returns supported database fields and payment history as JSON; it does not fabricate a historical payslip document.

## Manual verification

Use only a safe development or staging environment with synthetic accounts. Do not use `secureguard_db` for fixtures.

1. Sign in as `ADMIN` or `SUPER_ADMIN` and open **Payroll**.
2. Select a month and check summary totals against that month's salary rows and completed payments.
3. Select **Generate payroll** and generate a month. Confirm the result shows created and skipped counts. Run it again for the same month; existing guard-month rows should be skipped due to the database unique key.
4. Open an unapproved salary record. Change overtime and deductions and save. Confirm gross and net values use the formulas above. Try a deduction greater than gross; it should be rejected.
5. Approve the salary. Confirm its draft fields can no longer be edited.
6. Record a partial manual payment using a supported method. Confirm paid and outstanding balances update. Try a repeated transaction reference and an amount greater than the outstanding balance; both should be rejected.
7. Record the remaining amount and confirm the salary becomes `PAID` with zero outstanding.
8. Sign in as the salary's `GUARD` and open **My Salary**. Confirm only that guard's statements and payment history appear. Try another guard's salary ID and confirm it is not exposed.
9. Sign in as `SUPERVISOR` and `CLIENT`; salary routes should return forbidden and payroll navigation should not appear.
10. Inspect `audit_logs` for salary creation, update, approval, payroll generation, and payment actions. The log details intentionally omit payment amounts and transaction references.

## Automated checks

Run backend mocked tests:

```powershell
cd backend
npm test
```

The live integration suite is opt-in and refuses missing or unsafe URLs before importing Prisma or Express. Configure `SECUREGUARD_TEST_DATABASE_URL` in the current shell to a MySQL URL whose database is exactly `secureguard_test`, then run:

```powershell
npm run test:phase7:integration
```

The live suite creates uniquely named synthetic users and guard profile, tracks salary/payment/audit IDs, and removes only those fixtures in FK-safe order.
