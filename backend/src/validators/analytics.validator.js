import { HttpError } from '../utils/http-error.js';
import { parseAccountId } from './account.validator.js';

export const REPORT_TYPES = new Set(['employees', 'attendance', 'sites', 'assignments', 'leaves', 'payroll', 'invoices', 'payments', 'incidents']);
const STATUS_VALUES = {
  employees: new Set(['ACTIVE', 'INACTIVE']),
  sites: new Set(['ACTIVE', 'INACTIVE']),
  attendance: new Set(['PRESENT', 'ABSENT', 'LATE', 'HALF_DAY', 'ON_LEAVE']),
  assignments: new Set(['ACTIVE', 'COMPLETED', 'CANCELLED']),
  leaves: new Set(['PENDING', 'APPROVED', 'REJECTED']),
  payroll: new Set(['DRAFT', 'APPROVED', 'PARTIALLY_PAID', 'PAID']),
  invoices: new Set(['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED']),
  payments: new Set(['CREATED', 'PENDING', 'SUCCESS', 'FAILED', 'REFUNDED']),
  incidents: new Set(['OPEN', 'INVESTIGATING', 'RESOLVED', 'CLOSED']),
};
const SEVERITIES = new Set(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);
const EMPLOYEE_REPORT_ROLES = new Set(['SUPERVISOR', 'GUARD']);
function invalid(message = 'Invalid analytics request.') { throw new HttpError(400, message); }
function date(value, label) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) invalid(`${label} must use YYYY-MM-DD.`);
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) invalid(`${label} is invalid.`);
  return parsed;
}
export function validateAnalyticsRange(query = {}, { defaultDays = 30, allowExtra = false } = {}) {
  if (!allowExtra && Object.keys(query).some((key) => !['from', 'to'].includes(key))) invalid('Unsupported dashboard date filter.');
  const from = query.from === undefined ? new Date(Date.now() - defaultDays * 86400000) : date(query.from, 'Start date');
  const to = query.to === undefined ? new Date() : date(query.to, 'End date');
  if (from > to) invalid('Start date must be on or before end date.');
  if (to.getTime() - from.getTime() > 366 * 86400000) invalid('Date range cannot exceed 366 days.');
  return { from: new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate())), to: new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate(), 23, 59, 59, 999)) };
}
export function validateReportFilters(reportType, query = {}, { exportMode = false } = {}) {
  if (!REPORT_TYPES.has(reportType)) invalid('Report type is not supported.');
  const allowed = new Set(['from', 'to', 'employeeId', 'clientId', 'siteId', 'status', 'role', 'severity', 'search', 'page', 'pageSize']);
  if (Object.keys(query).some((key) => !allowed.has(key))) invalid('Unsupported report filter.');
  const compatible = {
    employees: new Set(['from', 'to', 'employeeId', 'status', 'role', 'search', 'page', 'pageSize']),
    attendance: new Set(['from', 'to', 'employeeId', 'clientId', 'siteId', 'status', 'search', 'page', 'pageSize']),
    sites: new Set(['from', 'to', 'clientId', 'siteId', 'status', 'search', 'page', 'pageSize']),
    assignments: new Set(['from', 'to', 'employeeId', 'clientId', 'siteId', 'status', 'search', 'page', 'pageSize']),
    leaves: new Set(['from', 'to', 'employeeId', 'siteId', 'status', 'search', 'page', 'pageSize']),
    payroll: new Set(['from', 'to', 'employeeId', 'status', 'search', 'page', 'pageSize']),
    invoices: new Set(['from', 'to', 'clientId', 'status', 'search', 'page', 'pageSize']),
    payments: new Set(['from', 'to', 'clientId', 'status', 'search', 'page', 'pageSize']),
    incidents: new Set(['from', 'to', 'employeeId', 'clientId', 'siteId', 'status', 'severity', 'search', 'page', 'pageSize']),
  }[reportType];
  if (Object.keys(query).some((key) => !compatible.has(key))) invalid('A filter is not supported for this report type.');
  const range = validateAnalyticsRange(query, { defaultDays: 90, allowExtra: true });
  const identifiers = {};
  for (const [queryKey, resultKey] of [['employeeId', 'employeeId'], ['clientId', 'clientId'], ['siteId', 'siteId']]) {
    if (query[queryKey] !== undefined) {
      const id = parseAccountId(String(query[queryKey]));
      if (!id) invalid(`${queryKey} must be a valid ID.`);
      identifiers[resultKey] = id;
    }
  }
  let status;
  if (query.status !== undefined && query.status !== '') {
    if (!STATUS_VALUES[reportType]?.has(query.status)) invalid('Status filter is not valid for this report.');
    status = query.status;
  }
  let role;
  if (query.role !== undefined && query.role !== '') {
    if (reportType !== 'employees' || !EMPLOYEE_REPORT_ROLES.has(query.role)) invalid('Role filter is not valid for this report.');
    role = query.role;
  }
  let severity;
  if (query.severity !== undefined && query.severity !== '') {
    if (reportType !== 'incidents' || !SEVERITIES.has(query.severity)) invalid('Severity filter is not valid for this report.');
    severity = query.severity;
  }
  const search = typeof query.search === 'string' ? query.search.trim() : '';
  if (search.length > 100) invalid('Search must be 100 characters or fewer.');
  const page = query.page === undefined ? 1 : Number(query.page);
  const pageSize = query.pageSize === undefined ? 25 : Number(query.pageSize);
  if (!Number.isSafeInteger(page) || page < 1 || page > 10000 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100 || (page - 1) * pageSize > 100000) invalid('Report pagination is invalid.');
  return { ...range, ...identifiers, ...(status ? { status } : {}), ...(role ? { role } : {}), ...(severity ? { severity } : {}), search, page, pageSize, exportMode };
}
