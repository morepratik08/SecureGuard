import { Prisma } from '@prisma/client';
import prisma from '../config/prisma.js';
import { HttpError } from '../utils/http-error.js';
import { REPORT_TYPES } from '../validators/analytics.validator.js';

const ADMINS = new Set(['SUPER_ADMIN', 'ADMIN']);
const ZERO = new Prisma.Decimal('0.00');
const money = (value) => (value instanceof Prisma.Decimal ? value : new Prisma.Decimal(String(value ?? 0))).toFixed(2);
const isoDate = (value) => value instanceof Date ? value.toISOString().slice(0, 10) : null;
const isoTime = (value) => value instanceof Date ? value.toISOString() : null;
function groups(rows) { return Object.fromEntries(rows.map((row) => [row.status ?? 'UNSPECIFIED', row._count._all])); }
function adminOnly(actor) { if (!ADMINS.has(actor.role)) throw new HttpError(403, 'You are not authorized to view organization analytics.'); }

async function profileContext(actor) {
  if (actor.role === 'SUPERVISOR') {
    const profile = await prisma.supervisors.findUnique({ where: { user_id: BigInt(actor.id) }, select: { id: true } });
    if (!profile) throw new HttpError(403, 'Supervisor profile is unavailable.');
    return { profileId: profile.id, siteIds: (await prisma.sites.findMany({ where: { supervisor_id: profile.id }, select: { id: true } })).map(({ id }) => id) };
  }
  if (actor.role === 'GUARD') {
    const profile = await prisma.guards.findUnique({ where: { user_id: BigInt(actor.id) }, select: { id: true } });
    if (!profile) throw new HttpError(403, 'Guard profile is unavailable.');
    return { profileId: profile.id };
  }
  if (actor.role === 'CLIENT') {
    const profile = await prisma.clients.findUnique({ where: { user_id: BigInt(actor.id) }, select: { id: true } });
    if (!profile) throw new HttpError(403, 'Client profile is unavailable.');
    return { profileId: profile.id, siteIds: (await prisma.sites.findMany({ where: { client_id: profile.id }, select: { id: true } })).map(({ id }) => id) };
  }
  adminOnly(actor);
  return {};
}
function dayRange(from, to) { return { gte: from, lte: to }; }
function aggregateStatuses(rows) { return groups(rows); }
function dateMap(rows) {
  const result = new Map();
  for (const row of rows) {
    const key = isoDate(row.attendance_date);
    if (!result.has(key)) result.set(key, { date: key, PRESENT: 0, ABSENT: 0, LATE: 0, HALF_DAY: 0, ON_LEAVE: 0 });
    result.get(key)[row.status ?? 'PRESENT'] += row._count._all;
  }
  return [...result.values()].sort((a, b) => a.date.localeCompare(b.date));
}
async function adminDashboard(from, to, { superAdmin = false } = {}) {
  const attendanceWhere = { attendance_date: dayRange(from, to) };
  const [guardGroups, supervisorGroups, guardCount, supervisorCount, activeEmployeeUsers, inactiveEmployeeUsers, activeClients, inactiveClients, activeSites, inactiveSites,
    activeAssignments, attendanceGroups, attendanceTrend, pendingAttendance, leaveGroups, salaries, salaryPaidRange, salaryPaidAll, invoiceTotals, openInvoiceTotals,
    invoicePaidRange, invoicePaidAll, openInvoicePaid, paymentStatuses, incidentSeverity, incidentStatuses, recentIncidents, recentAudit, sitesCount] = await Promise.all([
    prisma.guards.groupBy({ by: ['employment_status'], _count: { _all: true } }),
    prisma.supervisors.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.guards.count(), prisma.supervisors.count(),
    prisma.users.count({ where: { role: { in: ['GUARD', 'SUPERVISOR'] }, is_active: true } }), prisma.users.count({ where: { role: { in: ['GUARD', 'SUPERVISOR'] }, OR: [{ is_active: false }, { is_active: null }] } }),
    prisma.clients.count({ where: { status: 'ACTIVE', users: { is: { is_active: true } } } }),
    prisma.clients.count({ where: { OR: [{ status: 'INACTIVE' }, { users: { is: { is_active: false } } }] } }),
    prisma.sites.count({ where: { status: 'ACTIVE' } }), prisma.sites.count({ where: { status: 'INACTIVE' } }),
    prisma.assignments.count({ where: { status: 'ACTIVE', start_date: { lte: to }, OR: [{ end_date: null }, { end_date: { gte: from } }] } }),
    prisma.attendance.groupBy({ by: ['status'], where: attendanceWhere, _count: { _all: true } }),
    prisma.attendance.groupBy({ by: ['attendance_date', 'status'], where: attendanceWhere, _count: { _all: true }, orderBy: { attendance_date: 'asc' }, take: 5000 }),
    prisma.attendance.count({ where: { ...attendanceWhere, verified_by: null } }),
    prisma.leaves.groupBy({ by: ['status'], where: { start_date: dayRange(from, to) }, _count: { _all: true } }),
    prisma.salaries.aggregate({ where: { status: { in: ['APPROVED', 'PARTIALLY_PAID', 'PAID'] } }, _sum: { net_salary: true }, _count: { _all: true } }),
    prisma.salary_payments.aggregate({ where: { status: 'COMPLETED', payment_date: dayRange(from, to) }, _sum: { amount: true } }),
    prisma.salary_payments.aggregate({ where: { status: 'COMPLETED' }, _sum: { amount: true } }),
    prisma.invoices.aggregate({ _sum: { total_amount: true }, _count: { _all: true } }),
    prisma.invoices.aggregate({ where: { status: { in: ['ISSUED', 'PARTIALLY_PAID', 'OVERDUE'] } }, _sum: { total_amount: true } }),
    prisma.payments.aggregate({ where: { status: 'SUCCESS', paid_at: dayRange(from, to) }, _sum: { amount: true } }),
    prisma.payments.aggregate({ where: { status: 'SUCCESS' }, _sum: { amount: true } }),
    prisma.payments.aggregate({ where: { status: 'SUCCESS', invoices: { is: { status: { in: ['ISSUED', 'PARTIALLY_PAID', 'OVERDUE'] } } } }, _sum: { amount: true } }),
    prisma.payments.groupBy({ by: ['status'], _count: { _all: true }, _sum: { amount: true } }),
    prisma.incidents.groupBy({ by: ['severity'], where: { incident_time: attendanceWhere.attendance_date }, _count: { _all: true } }), prisma.incidents.groupBy({ by: ['status'], where: { incident_time: attendanceWhere.attendance_date }, _count: { _all: true } }),
    prisma.incidents.findMany({ where: { incident_time: attendanceWhere.attendance_date }, orderBy: [{ incident_time: 'desc' }, { id: 'desc' }], take: 8, select: { id: true, incident_title: true, severity: true, status: true, incident_time: true, sites: { select: { site_name: true } } } }),
    prisma.audit_logs.findMany({ where: superAdmin ? {} : { entity_type: { in: ['EMPLOYEE', 'SITE', 'ASSIGNMENT', 'ATTENDANCE', 'LEAVE'] } }, orderBy: [{ created_at: 'desc' }, { id: 'desc' }], take: 12, select: { action: true, entity_type: true, entity_id: true, created_at: true, users: { select: { name: true } } } }),
    prisma.sites.count(),
  ]);
  const payrollTotal = salaries._sum.net_salary ?? ZERO;
  const salaryPaid = salaryPaidAll._sum.amount ?? ZERO;
  const invoicesTotal = invoiceTotals._sum.total_amount ?? ZERO;
  const invoicePaid = invoicePaidAll._sum.amount ?? ZERO;
  return {
    range: { from: isoDate(from), to: isoDate(to) },
    workforce: { guards: guardCount, supervisors: supervisorCount, employees: guardCount + supervisorCount, active_employees: activeEmployeeUsers, inactive_employees: inactiveEmployeeUsers, active_guards: guardGroups.filter((row) => row.employment_status === 'ACTIVE').reduce((n, row) => n + row._count._all, 0), inactive_guards: guardGroups.filter((row) => ['INACTIVE', 'TERMINATED'].includes(row.employment_status)).reduce((n, row) => n + row._count._all, 0), guard_employment_status: Object.fromEntries(guardGroups.map((row) => [row.employment_status ?? 'UNSPECIFIED', row._count._all])), supervisor_status: Object.fromEntries(supervisorGroups.map((row) => [row.status ?? 'UNSPECIFIED', row._count._all])) },
    clients: { active: activeClients, inactive: inactiveClients }, sites: { total: sitesCount, active: activeSites, inactive: inactiveSites }, assignments: { active: activeAssignments },
    attendance: { total: attendanceGroups.reduce((n, row) => n + row._count._all, 0), by_status: aggregateStatuses(attendanceGroups), trend: dateMap(attendanceTrend) },
    leaves: { total: leaveGroups.reduce((n, row) => n + row._count._all, 0), by_status: aggregateStatuses(leaveGroups), pending: leaveGroups.find((row) => row.status === 'PENDING')?._count._all ?? 0 },
    payroll: { salary_records: salaries._count._all, net_salary_total: money(payrollTotal), total_paid: money(salaryPaid), paid_in_range: money(salaryPaidRange._sum.amount ?? ZERO), outstanding_estimate: money(Prisma.Decimal.max(payrollTotal.minus(salaryPaid), 0)) },
    invoices: { count: invoiceTotals._count._all, total: money(invoicesTotal), total_paid: money(invoicePaid), paid_in_range: money(invoicePaidRange._sum.amount ?? ZERO), outstanding_estimate: money(Prisma.Decimal.max((openInvoiceTotals._sum.total_amount ?? ZERO).minus(openInvoicePaid._sum.amount ?? ZERO), 0)), payment_status: Object.fromEntries(paymentStatuses.map((row) => [row.status ?? 'UNSPECIFIED', { count: row._count._all, amount: money(row._sum.amount ?? ZERO) }])) },
    pending_attendance_verification: pendingAttendance,
    incidents: { by_severity: Object.fromEntries(incidentSeverity.map((row) => [row.severity ?? 'UNSPECIFIED', row._count._all])), by_status: aggregateStatuses(incidentStatuses), recent: recentIncidents.map((row) => ({ id: row.id.toString(), title: row.incident_title, severity: row.severity ?? 'LOW', status: row.status ?? 'OPEN', incident_time: isoTime(row.incident_time), site_name: row.sites.site_name })) },
    recent_activity: recentAudit.map((row) => ({ action: row.action, entity_type: row.entity_type, entity_id: row.entity_id?.toString() ?? null, created_at: isoTime(row.created_at), actor_name: row.users?.name ?? 'System' })),
  };
}

export async function getDashboard(actor, { from, to }) {
  if (actor.role === 'SUPER_ADMIN') return { dashboard: 'super-admin', ...(await adminDashboard(from, to, { superAdmin: true })) };
  if (actor.role === 'ADMIN') return { dashboard: 'admin', ...(await adminDashboard(from, to)) };
  if (actor.role === 'SUPERVISOR') return { dashboard: 'supervisor', ...(await supervisorDashboard(actor, from, to)) };
  if (actor.role === 'GUARD') return { dashboard: 'guard', ...(await guardDashboard(actor, from, to)) };
  if (actor.role === 'CLIENT') return { dashboard: 'client', ...(await clientDashboard(actor, from, to)) };
  throw new HttpError(403, 'Dashboard is not available for this account.');
}

async function supervisorDashboard(actor, from, to) {
  const { profileId, siteIds } = await profileContext(actor);
  const siteWhere = { supervisor_id: profileId };
  const siteIdWhere = { in: siteIds };
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  const [sites, assignments, attendanceRows, attendanceGroups, pendingAttendance, absent, incidents, pendingLeaves] = await Promise.all([
    prisma.sites.findMany({
      where: siteWhere,
      select: {
        id: true, site_name: true, required_guards: true, status: true,
        assignments: {
          where: {
            status: 'ACTIVE', start_date: { lte: to },
            OR: [{ end_date: null }, { end_date: { gte: from } }],
            guards: { is: { employment_status: 'ACTIVE', users: { is: { is_active: true } } } },
          },
          select: { id: true, guards: { select: { id: true, employee_code: true, users: { select: { name: true } } } } },
        },
      },
    }),
    prisma.assignments.findMany({
      where: {
        site_id: siteIdWhere, status: 'ACTIVE', start_date: { gte: today, lte: to },
        OR: [{ end_date: null }, { end_date: { gte: today } }],
        guards: { is: { employment_status: 'ACTIVE', users: { is: { is_active: true } } } },
      },
      orderBy: { start_date: 'asc' }, take: 500,
      select: { id: true, start_date: true, end_date: true, sites: { select: { site_name: true } }, shifts: { select: { shift_name: true, start_time: true, end_time: true } }, guards: { select: { employee_code: true, users: { select: { name: true } } } } },
    }),
    prisma.attendance.findMany({ where: { site_id: siteIdWhere, attendance_date: dayRange(from, to) }, orderBy: { attendance_date: 'desc' }, take: 500, select: { id: true, attendance_date: true, status: true, verified_by: true, guards: { select: { employee_code: true, users: { select: { name: true } } } }, sites: { select: { site_name: true } } } }),
    prisma.attendance.groupBy({ by: ['status'], where: { site_id: siteIdWhere, attendance_date: dayRange(from, to) }, _count: { _all: true } }),
    prisma.attendance.count({ where: { site_id: siteIdWhere, attendance_date: dayRange(from, to), verified_by: null } }),
    prisma.attendance.count({ where: { site_id: siteIdWhere, attendance_date: dayRange(from, to), status: 'ABSENT' } }),
    prisma.incidents.findMany({ where: { site_id: siteIdWhere, incident_time: dayRange(from, to) }, orderBy: { incident_time: 'desc' }, take: 10, select: { id: true, incident_title: true, severity: true, status: true, incident_time: true, sites: { select: { site_name: true } } } }),
    prisma.leaves.count({ where: { status: 'PENDING', guards: { is: { assignments: { some: { site_id: siteIdWhere, status: 'ACTIVE' } } } } } }),
  ]);
  const auditScopes = [
    ...(siteIds.length ? [{ entity_type: 'SITE', entity_id: { in: siteIds } }] : []),
    ...(assignments.length ? [{ entity_type: 'ASSIGNMENT', entity_id: { in: assignments.map((row) => row.id) } }] : []),
    ...(attendanceRows.length ? [{ entity_type: 'ATTENDANCE', entity_id: { in: attendanceRows.map((row) => row.id) } }] : []),
    ...(incidents.length ? [{ entity_type: 'INCIDENT', entity_id: { in: incidents.map((row) => row.id) } }] : []),
  ];
  const recentActivity = auditScopes.length ? await prisma.audit_logs.findMany({ where: { created_at: dayRange(from, to), OR: auditScopes }, orderBy: [{ created_at: 'desc' }, { id: 'desc' }], take: 10, select: { action: true, entity_type: true, created_at: true } }) : [];
  return { range: { from: isoDate(from), to: isoDate(to) }, sites: sites.map((site) => ({ id: site.id.toString(), name: site.site_name, status: site.status ?? 'ACTIVE', required_guards: site.required_guards ?? 1, deployed_guards: new Set(site.assignments.map((item) => item.guards.id.toString())).size })),
    assignments: assignments.map((row) => ({ id: row.id.toString(), start_date: isoDate(row.start_date), end_date: isoDate(row.end_date), site_name: row.sites.site_name, shift_name: row.shifts.shift_name, guard_name: row.guards.users.name, employee_code: row.guards.employee_code })),
    attendance: { by_status: aggregateStatuses(attendanceGroups), absent, pending_verification: pendingAttendance, recent: attendanceRows.map((row) => ({ id: row.id.toString(), date: isoDate(row.attendance_date), status: row.status ?? 'PRESENT', verified: row.verified_by !== null, guard_name: row.guards.users.name, employee_code: row.guards.employee_code, site_name: row.sites.site_name })) },
    pending_leaves: pendingLeaves, incidents: incidents.map((row) => ({ id: row.id.toString(), title: row.incident_title, severity: row.severity ?? 'LOW', status: row.status ?? 'OPEN', incident_time: isoTime(row.incident_time), site_name: row.sites.site_name })),
    recent_activity: recentActivity.map((row) => ({ action: row.action, entity_type: row.entity_type, created_at: isoTime(row.created_at) })) };
}

async function guardDashboard(actor, from, to) {
  const { profileId } = await profileContext(actor);
  const now = new Date(); const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [profile, assignments, attendance, monthGroups, leaves, salaries, notifications] = await Promise.all([
    prisma.guards.findUnique({ where: { id: profileId }, select: { id: true, employee_code: true, employment_status: true, joining_date: true, users: { select: { name: true, email: true, phone: true } } } }),
    prisma.assignments.findMany({ where: { guard_id: profileId, status: 'ACTIVE', start_date: { lte: to }, OR: [{ end_date: null }, { end_date: { gte: today } }] }, orderBy: { start_date: 'asc' }, take: 50, select: { id: true, start_date: true, end_date: true, sites: { select: { id: true, site_name: true, address: true } }, shifts: { select: { shift_name: true, start_time: true, end_time: true } } } }),
    prisma.attendance.findMany({ where: { guard_id: profileId, attendance_date: { gte: monthStart, lte: to } }, orderBy: { attendance_date: 'desc' }, take: 60, select: { id: true, attendance_date: true, check_in: true, check_out: true, status: true, sites: { select: { site_name: true } } } }),
    prisma.attendance.groupBy({ by: ['status'], where: { guard_id: profileId, attendance_date: { gte: monthStart, lte: to } }, _count: { _all: true } }),
    prisma.leaves.findMany({ where: { guard_id: profileId }, orderBy: { created_at: 'desc' }, take: 12, select: { id: true, start_date: true, end_date: true, status: true, created_at: true } }),
    prisma.salaries.findMany({ where: { guard_id: profileId }, orderBy: { salary_month: 'desc' }, take: 6, include: { salary_payments: { where: { status: 'COMPLETED' }, select: { amount: true } } } }),
    prisma.notifications.findMany({ where: { user_id: BigInt(actor.id) }, orderBy: { created_at: 'desc' }, take: 12, select: { id: true, title: true, message: true, is_read: true, created_at: true } }),
  ]);
  return { range: { from: isoDate(from), to: isoDate(to) }, profile: profile ? { name: profile.users.name, email: profile.users.email, phone: profile.users.phone, employee_code: profile.employee_code, employment_status: profile.employment_status ?? 'ACTIVE', joining_date: isoDate(profile.joining_date) } : null,
    assignments: assignments.map((row) => ({ id: row.id.toString(), start_date: isoDate(row.start_date), end_date: isoDate(row.end_date), site: { id: row.sites.id.toString(), name: row.sites.site_name, address: row.sites.address }, shift: { name: row.shifts.shift_name, start_time: row.shifts.start_time.toISOString().slice(11, 19), end_time: row.shifts.end_time.toISOString().slice(11, 19) }, today: row.start_date <= today && (!row.end_date || row.end_date >= today) })),
    attendance: { month: today.toISOString().slice(0, 7), by_status: aggregateStatuses(monthGroups), history: attendance.map((row) => ({ id: row.id.toString(), date: isoDate(row.attendance_date), check_in: isoTime(row.check_in), check_out: isoTime(row.check_out), status: row.status ?? 'PRESENT', site_name: row.sites.site_name })) },
    leave_requests: leaves.map((row) => ({ id: row.id.toString(), start_date: isoDate(row.start_date), end_date: isoDate(row.end_date), status: row.status ?? 'PENDING', created_at: isoTime(row.created_at) })),
    salaries: salaries.map((row) => { const paid = row.salary_payments.reduce((sum, payment) => sum.plus(payment.amount), ZERO); return { id: row.id.toString(), month: isoDate(row.salary_month), gross: money(row.gross_salary), net: money(row.net_salary), paid: money(paid), outstanding: money(Prisma.Decimal.max(new Prisma.Decimal(row.net_salary).minus(paid), 0)), status: row.status ?? 'DRAFT' }; }),
    notifications: notifications.map((row) => ({ id: row.id.toString(), title: row.title, message: row.message, is_read: row.is_read ?? false, created_at: isoTime(row.created_at) })) };
}

async function clientDashboard(actor, from, to) {
  const { profileId, siteIds } = await profileContext(actor);
  const [client, sites, invoiceAgg, openInvoiceAgg, paymentsAgg, invoices, incidents, paymentHistory] = await Promise.all([
    prisma.clients.findUnique({ where: { id: profileId }, select: { id: true, company_name: true, status: true } }),
    prisma.sites.findMany({
      where: { client_id: profileId }, orderBy: { site_name: 'asc' },
      select: {
        id: true, site_name: true, address: true, status: true, required_guards: true,
        assignments: {
          where: {
            status: 'ACTIVE', start_date: { lte: to },
            OR: [{ end_date: null }, { end_date: { gte: from } }],
            guards: { is: { employment_status: 'ACTIVE', users: { is: { is_active: true } } } },
          },
          select: { guard_id: true, guards: { select: { employee_code: true, users: { select: { name: true } } } } },
        },
      },
    }),
    prisma.invoices.aggregate({ where: { client_id: profileId }, _sum: { total_amount: true }, _count: { _all: true } }),
    prisma.invoices.aggregate({ where: { client_id: profileId, status: { in: ['ISSUED', 'PARTIALLY_PAID', 'OVERDUE'] } }, _sum: { total_amount: true } }),
    prisma.payments.aggregate({ where: { status: 'SUCCESS', paid_at: dayRange(from, to), invoices: { is: { client_id: profileId } } }, _sum: { amount: true } }),
    prisma.invoices.findMany({ where: { client_id: profileId }, orderBy: [{ issue_date: 'desc' }, { id: 'desc' }], take: 8, include: { payments: { select: { amount: true, status: true } } } }),
    prisma.incidents.findMany({ where: { site_id: { in: siteIds }, incident_time: dayRange(from, to) }, orderBy: { incident_time: 'desc' }, take: 8, select: { id: true, incident_title: true, severity: true, status: true, incident_time: true, sites: { select: { site_name: true } } } }),
    prisma.payments.findMany({ where: { invoices: { is: { client_id: profileId } } }, orderBy: [{ created_at: 'desc' }, { id: 'desc' }], take: 8, select: { amount: true, status: true, payment_method: true, paid_at: true, created_at: true, invoices: { select: { invoice_number: true } } } }),
  ]);
  const [paidAll, paidOpen] = await Promise.all([
    prisma.payments.aggregate({ where: { status: 'SUCCESS', invoices: { is: { client_id: profileId } } }, _sum: { amount: true } }),
    prisma.payments.aggregate({ where: { status: 'SUCCESS', invoices: { is: { client_id: profileId, status: { in: ['ISSUED', 'PARTIALLY_PAID', 'OVERDUE'] } } } }, _sum: { amount: true } }),
  ]);
  const paid = paidAll._sum.amount ?? ZERO; const total = invoiceAgg._sum.total_amount ?? ZERO;
  return { range: { from: isoDate(from), to: isoDate(to) }, organization: { id: client.id.toString(), company_name: client.company_name, status: client.status ?? 'ACTIVE', site_count: sites.length },
    sites: sites.map((site) => { const uniqueGuards = new Map(); for (const assignment of site.assignments) uniqueGuards.set(assignment.guard_id.toString(), { employee_code: assignment.guards.employee_code, name: assignment.guards.users.name }); return { id: site.id.toString(), name: site.site_name, address: site.address, status: site.status ?? 'ACTIVE', required_guards: site.required_guards ?? 1, deployed_guard_count: uniqueGuards.size, guards: [...uniqueGuards.values()] }; }),
    invoices: { count: invoiceAgg._count._all, total: money(total), paid: money(paid), outstanding: money(Prisma.Decimal.max((openInvoiceAgg._sum.total_amount ?? ZERO).minus(paidOpen._sum.amount ?? ZERO), 0)), recent: invoices.map((row) => { const settled = row.payments.filter((item) => item.status === 'SUCCESS').reduce((sum, item) => sum.plus(item.amount), ZERO); return { id: row.id.toString(), invoice_number: row.invoice_number, issue_date: isoDate(row.issue_date), due_date: isoDate(row.due_date), total: money(row.total_amount), paid: money(Prisma.Decimal.min(settled, row.total_amount)), outstanding: money(Prisma.Decimal.max(new Prisma.Decimal(row.total_amount).minus(settled), 0)), status: row.status ?? 'DRAFT' }; }) },
    payment_summary: { successful_in_range: money(paymentsAgg._sum.amount ?? ZERO), history: paymentHistory.map((row) => ({ invoice_number: row.invoices.invoice_number, amount: money(row.amount), status: row.status ?? 'CREATED', method: row.payment_method ?? '', paid_at: isoTime(row.paid_at), created_at: isoTime(row.created_at) })) },
    incidents: incidents.map((row) => ({ id: row.id.toString(), title: row.incident_title, severity: row.severity ?? 'LOW', status: row.status ?? 'OPEN', incident_time: isoTime(row.incident_time), site_name: row.sites.site_name })) };
}

function reportPermissions(actor, type) {
  const allowed = {
    SUPER_ADMIN: REPORT_TYPES, ADMIN: REPORT_TYPES,
    SUPERVISOR: new Set(['employees', 'attendance', 'sites', 'assignments', 'leaves', 'incidents']),
    GUARD: new Set(['employees', 'attendance', 'assignments', 'leaves', 'payroll', 'incidents']),
    CLIENT: new Set(['attendance', 'sites', 'assignments', 'invoices', 'payments', 'incidents']),
  };
  if (!allowed[actor.role]?.has(type)) throw new HttpError(403, 'You are not authorized to access this report.');
}
async function reportWhere(actor, type, filters) {
  reportPermissions(actor, type);
  const context = ADMINS.has(actor.role) ? {} : await profileContext(actor);
  const where = [];
  const rangeField = { employees: 'created_at', attendance: 'attendance_date', sites: 'created_at', assignments: 'start_date', leaves: 'start_date', payroll: 'salary_month', invoices: 'issue_date', payments: 'created_at', incidents: 'incident_time' }[type];
  where.push({ [rangeField]: dayRange(filters.from, filters.to) });
  if (type === 'employees') where.push({ role: { in: ['GUARD', 'SUPERVISOR'] } });
  if (filters.status) where.push(type === 'employees' ? { is_active: filters.status === 'ACTIVE' } : { status: filters.status });
  if (filters.severity) where.push({ severity: filters.severity });
  if (filters.role) where.push({ role: filters.role });
  if (filters.search) {
    const search = filters.search;
    const searchWhere = {
      employees: { OR: [{ name: { contains: search } }, { email: { contains: search } }] },
      attendance: { guards: { is: { OR: [{ employee_code: { contains: search } }, { users: { is: { name: { contains: search } } } }] } } },
      sites: { OR: [{ site_name: { contains: search } }, { address: { contains: search } }] },
      assignments: { guards: { is: { OR: [{ employee_code: { contains: search } }, { users: { is: { name: { contains: search } } } }] } } },
      leaves: { guards: { is: { OR: [{ employee_code: { contains: search } }, { users: { is: { name: { contains: search } } } }] } } },
      payroll: { guards: { is: { OR: [{ employee_code: { contains: search } }, { users: { is: { name: { contains: search } } } }] } } },
      invoices: { OR: [{ invoice_number: { contains: search } }, { clients: { is: { company_name: { contains: search } } } }] },
      payments: { invoices: { is: { OR: [{ invoice_number: { contains: search } }, { clients: { is: { company_name: { contains: search } } } }] } } },
      incidents: { OR: [{ incident_title: { contains: search } }, { sites: { is: { site_name: { contains: search } } } }] },
    };
    where.push(searchWhere[type]);
  }
  if (filters.employeeId) {
    const userId = filters.employeeId;
    const employeeWhere = {
      employees: { id: userId }, attendance: { guards: { is: { user_id: userId } } }, assignments: { guards: { is: { user_id: userId } } },
      leaves: { guards: { is: { user_id: userId } } }, payroll: { guards: { is: { user_id: userId } } }, incidents: { reported_by: userId },
    }[type];
    if (employeeWhere) where.push(employeeWhere);
  }
  if (filters.clientId) {
    const clientWhere = { sites: { client_id: filters.clientId }, attendance: { sites: { is: { client_id: filters.clientId } } }, assignments: { sites: { is: { client_id: filters.clientId } } }, incidents: { sites: { is: { client_id: filters.clientId } } }, invoices: { client_id: filters.clientId }, payments: { invoices: { is: { client_id: filters.clientId } } } }[type];
    const resolvedClientWhere = type === 'sites' ? { client_id: filters.clientId } : clientWhere;
    if (resolvedClientWhere) where.push(resolvedClientWhere);
  }
  if (filters.siteId) {
    const siteWhere = { sites: { id: filters.siteId }, attendance: { site_id: filters.siteId }, assignments: { site_id: filters.siteId }, incidents: { site_id: filters.siteId } }[type];
    const resolvedSiteWhere = type === 'sites' ? { id: filters.siteId } : siteWhere;
    if (resolvedSiteWhere) where.push(resolvedSiteWhere);
  }
  if (actor.role === 'SUPERVISOR') {
    const siteIds = context.siteIds ?? [];
    const scope = { employees: { role: 'GUARD', guards: { is: { assignments: { some: { site_id: { in: siteIds } } } } } }, attendance: { site_id: { in: siteIds } }, sites: { supervisor_id: context.profileId }, assignments: { site_id: { in: siteIds } }, leaves: { guards: { is: { assignments: { some: { site_id: { in: siteIds } } } } } }, incidents: { site_id: { in: siteIds } } }[type];
    where.push(scope);
  } else if (actor.role === 'GUARD') {
    const guardId = context.profileId;
    const scope = { employees: { id: BigInt(actor.id) }, attendance: { guard_id: guardId }, assignments: { guard_id: guardId }, leaves: { guard_id: guardId }, payroll: { guard_id: guardId }, incidents: { reported_by: BigInt(actor.id) } }[type];
    where.push(scope);
  } else if (actor.role === 'CLIENT') {
    const clientId = context.profileId; const siteIds = context.siteIds ?? [];
    const scope = { attendance: { site_id: { in: siteIds } }, sites: { client_id: clientId }, assignments: { site_id: { in: siteIds } }, invoices: { client_id: clientId }, payments: { invoices: { is: { client_id: clientId } } }, incidents: { site_id: { in: siteIds } } }[type];
    where.push(scope);
  }
  return where.length ? { AND: where } : {};
}

function reportConfig(type) {
  return {
    employees: { model: prisma.users, select: { id: true, name: true, role: true, is_active: true, created_at: true, guards: { select: { employee_code: true } }, supervisors: { select: { employee_code: true } } }, orderBy: [{ name: 'asc' }, { id: 'asc' }], fields: ['id', 'name', 'role', 'status', 'employee_code', 'created_at'] },
    attendance: { model: prisma.attendance, select: { attendance_date: true, check_in: true, check_out: true, status: true, guards: { select: { employee_code: true, users: { select: { name: true } } } }, sites: { select: { site_name: true } } }, orderBy: [{ attendance_date: 'desc' }, { id: 'desc' }], fields: ['date', 'employee_code', 'employee_name', 'site', 'status', 'check_in', 'check_out'] },
    sites: { model: prisma.sites, select: { site_name: true, status: true, required_guards: true, clients: { select: { company_name: true } }, assignments: { where: { status: 'ACTIVE' }, select: { guard_id: true } } }, orderBy: [{ site_name: 'asc' }, { id: 'asc' }], fields: ['site', 'client', 'status', 'required_guards', 'deployed_guards', 'coverage_percent'] },
    assignments: { model: prisma.assignments, select: { start_date: true, end_date: true, status: true, guards: { select: { employee_code: true, users: { select: { name: true } } } }, sites: { select: { site_name: true } }, shifts: { select: { shift_name: true } } }, orderBy: [{ start_date: 'desc' }, { id: 'desc' }], fields: ['employee_code', 'employee_name', 'site', 'shift', 'start_date', 'end_date', 'status'] },
    leaves: { model: prisma.leaves, select: { start_date: true, end_date: true, status: true, created_at: true, guards: { select: { employee_code: true, users: { select: { name: true } } } } }, orderBy: [{ start_date: 'desc' }, { id: 'desc' }], fields: ['employee_code', 'employee_name', 'start_date', 'end_date', 'status', 'created_at'] },
    payroll: { model: prisma.salaries, select: { salary_month: true, gross_salary: true, net_salary: true, status: true, guards: { select: { employee_code: true, users: { select: { name: true } } } }, salary_payments: { where: { status: 'COMPLETED' }, select: { amount: true } } }, orderBy: [{ salary_month: 'desc' }, { id: 'desc' }], fields: ['employee_code', 'employee_name', 'month', 'gross', 'net', 'paid', 'outstanding', 'status'] },
    invoices: { model: prisma.invoices, select: { invoice_number: true, issue_date: true, due_date: true, total_amount: true, status: true, clients: { select: { company_name: true } }, payments: { where: { status: 'SUCCESS' }, select: { amount: true } } }, orderBy: [{ issue_date: 'desc' }, { id: 'desc' }], fields: ['invoice_number', 'client', 'issue_date', 'due_date', 'total', 'paid', 'outstanding', 'status'] },
    payments: { model: prisma.payments, select: { amount: true, status: true, payment_method: true, paid_at: true, created_at: true, invoices: { select: { invoice_number: true, clients: { select: { company_name: true } } } } }, orderBy: [{ created_at: 'desc' }, { id: 'desc' }], fields: ['invoice_number', 'client', 'amount', 'status', 'payment_method', 'paid_at', 'created_at'] },
    incidents: { model: prisma.incidents, select: { incident_title: true, severity: true, status: true, incident_time: true, sites: { select: { site_name: true } } }, orderBy: [{ incident_time: 'desc' }, { id: 'desc' }], fields: ['title', 'site', 'severity', 'status', 'incident_time'] },
  }[type];
}
function safeReportRow(type, row) {
  if (type === 'employees') return { id: row.id.toString(), name: row.name, role: row.role, status: row.is_active ? 'ACTIVE' : 'INACTIVE', employee_code: row.guards?.employee_code ?? row.supervisors?.employee_code ?? '', created_at: isoTime(row.created_at) };
  if (type === 'attendance') return { date: isoDate(row.attendance_date), employee_code: row.guards.employee_code, employee_name: row.guards.users.name, site: row.sites.site_name, status: row.status ?? 'PRESENT', check_in: isoTime(row.check_in), check_out: isoTime(row.check_out) };
  if (type === 'sites') { const deployed = new Set(row.assignments.map((assignment) => assignment.guard_id.toString())).size; const required = row.required_guards ?? 1; return { site: row.site_name, client: row.clients.company_name, status: row.status ?? 'ACTIVE', required_guards: required, deployed_guards: deployed, coverage_percent: required > 0 ? Math.min(100, Math.round((deployed / required) * 100)) : null }; }
  if (type === 'assignments') return { employee_code: row.guards.employee_code, employee_name: row.guards.users.name, site: row.sites.site_name, shift: row.shifts.shift_name, start_date: isoDate(row.start_date), end_date: isoDate(row.end_date), status: row.status ?? 'ACTIVE' };
  if (type === 'leaves') return { employee_code: row.guards.employee_code, employee_name: row.guards.users.name, start_date: isoDate(row.start_date), end_date: isoDate(row.end_date), status: row.status ?? 'PENDING', created_at: isoTime(row.created_at) };
  if (type === 'payroll') { const paid = row.salary_payments.reduce((sum, payment) => sum.plus(payment.amount), ZERO); return { employee_code: row.guards.employee_code, employee_name: row.guards.users.name, month: isoDate(row.salary_month), gross: money(row.gross_salary), net: money(row.net_salary), paid: money(paid), outstanding: money(Prisma.Decimal.max(new Prisma.Decimal(row.net_salary).minus(paid), 0)), status: row.status ?? 'DRAFT' }; }
  if (type === 'invoices') { const paid = row.payments.reduce((sum, payment) => sum.plus(payment.amount), ZERO); return { invoice_number: row.invoice_number, client: row.clients.company_name, issue_date: isoDate(row.issue_date), due_date: isoDate(row.due_date), total: money(row.total_amount), paid: money(Prisma.Decimal.min(paid, row.total_amount)), outstanding: money(Prisma.Decimal.max(new Prisma.Decimal(row.total_amount).minus(paid), 0)), status: row.status ?? 'DRAFT' }; }
  if (type === 'payments') return { invoice_number: row.invoices.invoice_number, client: row.invoices.clients.company_name, amount: money(row.amount), status: row.status ?? 'CREATED', payment_method: row.payment_method ?? '', paid_at: isoTime(row.paid_at), created_at: isoTime(row.created_at) };
  return { title: row.incident_title, site: row.sites.site_name, severity: row.severity ?? 'LOW', status: row.status ?? 'OPEN', incident_time: isoTime(row.incident_time) };
}
export async function listReport(actor, type, filters) {
  const config = reportConfig(type); const where = await reportWhere(actor, type, filters);
  const [rows, total] = await Promise.all([config.model.findMany({ where, select: config.select, orderBy: config.orderBy, skip: (filters.page - 1) * filters.pageSize, take: filters.pageSize }), config.model.count({ where })]);
  return { reportType: type, fields: config.fields, records: rows.map((row) => safeReportRow(type, row)), pagination: { page: filters.page, pageSize: filters.pageSize, total, totalPages: Math.ceil(total / filters.pageSize) } };
}
function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[\s\uFEFF]*[=+@\-]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}
export function createCsv(fields, records) {
  return [fields.map(csvCell).join(','), ...records.map((record) => fields.map((field) => csvCell(record[field])).join(','))].join('\r\n');
}
export async function exportReport(actor, type, filters) {
  const config = reportConfig(type); const where = await reportWhere(actor, type, filters);
  const total = await config.model.count({ where });
  const maxRows = 5000;
  if (total > maxRows) throw new HttpError(413, 'This report exceeds 5,000 rows. Add filters before exporting.');
  const rows = await config.model.findMany({ where, select: config.select, orderBy: config.orderBy, take: maxRows });
  const records = rows.map((row) => safeReportRow(type, row));
  const fields = config.fields;
  await prisma.audit_logs.create({ data: { user_id: BigInt(actor.id), action: 'REPORT_EXPORTED', entity_type: 'REPORT', details: { report_type: type, row_count: records.length } } });
  return { filename: `secureguard-${type}-report-${new Date().toISOString().slice(0, 10)}.csv`, csv: createCsv(fields, records) };
}
