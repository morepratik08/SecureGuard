import assert from 'node:assert/strict';
import { test } from 'node:test';
import prisma from '../src/config/prisma.js';
import { createCsv, listReport } from '../src/services/analytics.service.js';
import { validateAnalyticsRange, validateReportFilters } from '../src/validators/analytics.validator.js';

test('dashboard and report date filters reject invalid, inverted, and excessive ranges', () => {
  assert.throws(() => validateAnalyticsRange({ from: '2026-02-02', to: '2026-02-01' }), (error) => error.statusCode === 400);
  assert.throws(() => validateAnalyticsRange({ from: '2025-01-01', to: '2026-02-01' }), (error) => error.statusCode === 400);
  assert.throws(() => validateAnalyticsRange({ from: 'not-a-date' }), (error) => error.statusCode === 400);
});

test('report filters validate supported report-specific fields and bounded pagination', () => {
  const filter = validateReportFilters('incidents', { from: '2026-01-01', to: '2026-01-31', severity: 'HIGH', status: 'OPEN', siteId: '42', page: '2' });
  assert.equal(filter.severity, 'HIGH'); assert.equal(filter.siteId, 42n); assert.equal(filter.page, 2);
  assert.throws(() => validateReportFilters('payroll', { severity: 'HIGH' }), (error) => error.statusCode === 400);
  assert.throws(() => validateReportFilters('incidents', { status: 'PAID' }), (error) => error.statusCode === 400);
  assert.throws(() => validateReportFilters('sites', { role: 'ADMIN' }), (error) => error.statusCode === 400);
  assert.throws(() => validateReportFilters('not-a-report', {}), (error) => error.statusCode === 400);
});

test('CSV quoting handles commas, quotes and newlines and neutralizes spreadsheet formulas', () => {
  const output = createCsv(['person', 'note'], [{ person: '=1+1', note: 'Hello, "SecureGuard"\nreview' }]);
  assert.equal(output, '"person","note"\r\n"\'=1+1","Hello, ""SecureGuard""\nreview"');
  assert.match(createCsv(['cell'], [{ cell: '  @SUM(A1:A2)' }]), /"'  @SUM/);
  assert.match(createCsv(['cell'], [{ cell: '\uFEFF=HYPERLINK("x")' }]), /"'\uFEFF=/);
});

test('report service denies unsupported roles before issuing a report query', async () => {
  await assert.rejects(listReport({ id: '11', role: 'SUPERVISOR' }, 'payroll', validateReportFilters('payroll', {})), (error) => error.statusCode === 403);
  await assert.rejects(listReport({ id: '12', role: 'CLIENT' }, 'employees', validateReportFilters('employees', {})), (error) => error.statusCode === 403);
});

test('client site report intersects filters with authenticated organization ownership', async () => {
  const original = { client: prisma.clients.findUnique, sites: prisma.sites.findMany, count: prisma.sites.count };
  let observedWhere;
  try {
    prisma.clients.findUnique = async () => ({ id: 23n });
    prisma.sites.findMany = async (args) => {
      if (args.select?.id && args.where?.client_id === 23n) return [{ id: 31n }];
      observedWhere = args.where;
      return [{ site_name: 'Owned site', status: 'ACTIVE', required_guards: 1, clients: { company_name: 'Owned company' }, assignments: [] }];
    };
    prisma.sites.count = async (args) => { observedWhere ??= args.where; return 1; };
    const result = await listReport({ id: '20', role: 'CLIENT' }, 'sites', validateReportFilters('sites', {}));
    assert.equal(result.records[0].site, 'Owned site');
    assert.ok(JSON.stringify(observedWhere, (_key, value) => typeof value === 'bigint' ? value.toString() : value).includes('23'));
  } finally {
    prisma.clients.findUnique = original.client; prisma.sites.findMany = original.sites; prisma.sites.count = original.count;
  }
});
