import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { bootstrapIntegrationTest } from './integration-test-bootstrap.js';

const { app, prisma, bcrypt } = await bootstrapIntegrationTest(process.env.SECUREGUARD_TEST_DATABASE_URL);
const runId = randomUUID().replaceAll('-', '').slice(0, 16);
const password = 'Phase9-Integration-Passphrase!';
const emails = ['superadmin', 'admin', 'supervisor', 'guard', 'client', 'other-supervisor', 'other-client'].map((name) => `p9-${name}-${runId}@example.test`);
const ids = { users: [], guards: [], supervisors: [], clients: [], sites: [], shifts: [], assignments: [], attendance: [], incidents: [] };
let server; let connected = false; let baseUrl; const tokens = {};

async function api(method, path, { token, body } = {}) {
  const response = await fetch(`${baseUrl}${path}`, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const contentType = response.headers.get('content-type') || '';
  return { response, body: contentType.includes('application/json') ? await response.json() : await response.text() };
}
async function login(email) {
  const { response, body } = await api('POST', '/api/auth/login', { body: { email, password } });
  assert.equal(response.status, 200, 'synthetic test user login should succeed');
  return body.token;
}
async function cleanup() {
  const fixtures = await prisma.users.findMany({ where: { email: { in: emails } }, select: { id: true } });
  ids.users = [...new Set([...ids.users, ...fixtures.map((row) => row.id)])];
  const [guards, supervisors, clients] = await Promise.all([
    prisma.guards.findMany({ where: { user_id: { in: ids.users } }, select: { id: true } }),
    prisma.supervisors.findMany({ where: { user_id: { in: ids.users } }, select: { id: true } }),
    prisma.clients.findMany({ where: { user_id: { in: ids.users } }, select: { id: true } }),
  ]);
  ids.guards = [...new Set([...ids.guards, ...guards.map((row) => row.id)])];
  ids.supervisors = [...new Set([...ids.supervisors, ...supervisors.map((row) => row.id)])];
  ids.clients = [...new Set([...ids.clients, ...clients.map((row) => row.id)])];
  if (ids.guards.length || ids.supervisors.length || ids.clients.length) {
    const sites = await prisma.sites.findMany({ where: { OR: [ ...(ids.clients.length ? [{ client_id: { in: ids.clients } }] : []), ...(ids.supervisors.length ? [{ supervisor_id: { in: ids.supervisors } }] : []) ] }, select: { id: true } });
    ids.sites = [...new Set([...ids.sites, ...sites.map((row) => row.id)])];
  }
  if (ids.sites.length) {
    const [assignments, incidents] = await Promise.all([
      prisma.assignments.findMany({ where: { site_id: { in: ids.sites } }, select: { id: true } }),
      prisma.incidents.findMany({ where: { site_id: { in: ids.sites }, reported_by: { in: ids.users } }, select: { id: true } }),
    ]);
    ids.assignments = [...new Set([...ids.assignments, ...assignments.map((row) => row.id)])];
    ids.incidents = [...new Set([...ids.incidents, ...incidents.map((row) => row.id)])];
  }
  if (ids.assignments.length) {
    const [attendance, assignments] = await Promise.all([
      prisma.attendance.findMany({ where: { assignment_id: { in: ids.assignments } }, select: { id: true } }),
      prisma.assignments.findMany({ where: { id: { in: ids.assignments } }, select: { shift_id: true } }),
    ]);
    ids.attendance = [...new Set([...ids.attendance, ...attendance.map((row) => row.id)])];
    ids.shifts = [...new Set([...ids.shifts, ...assignments.map((row) => row.shift_id)])];
  }
  await prisma.$transaction(async (tx) => {
    if (ids.attendance.length) await tx.attendance.deleteMany({ where: { id: { in: ids.attendance } } });
    if (ids.incidents.length) await tx.incidents.deleteMany({ where: { id: { in: ids.incidents } } });
    if (ids.users.length) await tx.audit_logs.deleteMany({ where: { user_id: { in: ids.users }, action: 'REPORT_EXPORTED', entity_type: 'REPORT' } });
    if (ids.assignments.length) await tx.assignments.deleteMany({ where: { id: { in: ids.assignments } } });
    if (ids.sites.length) await tx.sites.deleteMany({ where: { id: { in: ids.sites } } });
    if (ids.shifts.length) await tx.shifts.deleteMany({ where: { id: { in: ids.shifts } } });
    if (ids.clients.length) await tx.clients.deleteMany({ where: { id: { in: ids.clients } } });
    if (ids.guards.length) await tx.guards.deleteMany({ where: { id: { in: ids.guards } } });
    if (ids.supervisors.length) await tx.supervisors.deleteMany({ where: { id: { in: ids.supervisors } } });
    if (ids.users.length) await tx.users.deleteMany({ where: { id: { in: ids.users } } });
  });
}

before(async () => {
  await prisma.$connect(); connected = true;
  const engines = await prisma.$queryRaw`SELECT TABLE_NAME AS table_name, ENGINE AS engine FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('users', 'guards', 'supervisors', 'clients', 'sites', 'shifts', 'assignments', 'attendance', 'incidents', 'leaves', 'salaries', 'invoices', 'payments', 'audit_logs')`;
  assert.equal(engines.length, 14, 'dashboard/report tables must exist in secureguard_test');
  assert.ok(engines.every((table) => table.engine === 'InnoDB'), 'dashboard/report fixture tables must use InnoDB');
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  const tomorrow = new Date(today); tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const fixture = await prisma.$transaction(async (tx) => {
    const createUser = (name, email, role) => tx.users.create({ data: { name, email, password_hash: bcrypt.hashSync(password, 4), role, is_active: true }, select: { id: true, email: true } });
    const superAdmin = await createUser('Phase 9 Super Admin', emails[0], 'SUPER_ADMIN');
    const admin = await createUser('Phase 9 Admin', emails[1], 'ADMIN');
    const supervisorUser = await createUser('Phase 9 Supervisor', emails[2], 'SUPERVISOR');
    const guardUser = await createUser('=Phase9 Guard Formula', emails[3], 'GUARD');
    const clientUser = await createUser('Phase 9 Client', emails[4], 'CLIENT');
    const otherSupervisorUser = await createUser('Phase 9 Other Supervisor', emails[5], 'SUPERVISOR');
    const otherClientUser = await createUser('Phase 9 Other Client', emails[6], 'CLIENT');
    const supervisor = await tx.supervisors.create({ data: { user_id: supervisorUser.id, employee_code: `P9S-${runId}`, joining_date: new Date('2025-01-01T00:00:00Z'), status: 'ACTIVE' } });
    const otherSupervisor = await tx.supervisors.create({ data: { user_id: otherSupervisorUser.id, employee_code: `P9X-${runId}`, joining_date: new Date('2025-01-01T00:00:00Z'), status: 'ACTIVE' } });
    const guard = await tx.guards.create({ data: { user_id: guardUser.id, employee_code: `P9G-${runId}`, joining_date: new Date('2025-01-01T00:00:00Z'), base_salary: '12000.00', employment_status: 'ACTIVE' } });
    const client = await tx.clients.create({ data: { user_id: clientUser.id, company_name: `Phase 9 Client ${runId}`, status: 'ACTIVE' } });
    const otherClient = await tx.clients.create({ data: { user_id: otherClientUser.id, company_name: `Phase 9 Other ${runId}`, status: 'ACTIVE' } });
    const site = await tx.sites.create({ data: { client_id: client.id, supervisor_id: supervisor.id, site_name: `P9 Own ${runId}`, address: 'Test-only address', required_guards: 1, status: 'ACTIVE' } });
    const otherSite = await tx.sites.create({ data: { client_id: otherClient.id, supervisor_id: otherSupervisor.id, site_name: `P9 Foreign ${runId}`, address: 'Other test-only address', required_guards: 1, status: 'ACTIVE' } });
    const shift = await tx.shifts.create({ data: { shift_name: `P9 Shift ${runId}`, start_time: new Date('1970-01-01T08:00:00Z'), end_time: new Date('1970-01-01T16:00:00Z'), is_active: true } });
    const assignment = await tx.assignments.create({ data: { guard_id: guard.id, site_id: site.id, shift_id: shift.id, assigned_by: admin.id, start_date: today, end_date: tomorrow, status: 'ACTIVE' } });
    const attendance = await tx.attendance.create({ data: { assignment_id: assignment.id, guard_id: guard.id, site_id: site.id, attendance_date: today, status: 'PRESENT' } });
    const incident = await tx.incidents.create({ data: { site_id: site.id, reported_by: guardUser.id, incident_title: `P9 incident ${runId}`, description: 'Synthetic report fixture', severity: 'LOW', status: 'OPEN', incident_time: new Date() } });
    return { superAdmin, admin, supervisorUser, guardUser, clientUser, supervisor, otherSupervisor, guard, client, otherClient, site, otherSite, shift, assignment, attendance, incident };
  });
  ids.users.push(fixture.superAdmin.id, fixture.admin.id, fixture.supervisorUser.id, fixture.guardUser.id, fixture.clientUser.id, fixture.otherSupervisorUser.id, fixture.otherClientUser.id);
  ids.supervisors.push(fixture.supervisor.id, fixture.otherSupervisor.id); ids.guards.push(fixture.guard.id); ids.clients.push(fixture.client.id, fixture.otherClient.id);
  ids.sites.push(fixture.site.id, fixture.otherSite.id); ids.shifts.push(fixture.shift.id); ids.assignments.push(fixture.assignment.id); ids.attendance.push(fixture.attendance.id); ids.incidents.push(fixture.incident.id);
  [tokens.superAdmin, tokens.admin, tokens.supervisor, tokens.guard, tokens.client] = await Promise.all([fixture.superAdmin, fixture.admin, fixture.supervisorUser, fixture.guardUser, fixture.clientUser].map((user) => login(user.email)));
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  try { if (connected) await cleanup(); } finally { await prisma.$disconnect(); }
});

test('role-specific dashboard endpoints return only scoped site and personal data', async () => {
  const range = `?from=${new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10)}&to=${new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10)}`;
  for (const [path, role] of [['super-admin', 'superAdmin'], ['admin', 'admin'], ['supervisor', 'supervisor'], ['guard', 'guard'], ['client', 'client']]) {
    const { response, body } = await api('GET', `/api/dashboard/${path}${range}`, { token: tokens[role] }); assert.equal(response.status, 200, `${path} dashboard should return data`); assert.equal(body.dashboard, path);
  }
  const supervisor = await api('GET', `/api/dashboard/supervisor${range}`, { token: tokens.supervisor });
  assert.deepEqual(supervisor.body.sites.map((site) => site.name), [`P9 Own ${runId}`]);
  const client = await api('GET', `/api/dashboard/client${range}`, { token: tokens.client });
  assert.deepEqual(client.body.sites.map((site) => site.name), [`P9 Own ${runId}`]);
  const guard = await api('GET', `/api/dashboard/guard${range}`, { token: tokens.guard });
  assert.equal(guard.body.profile.employee_code, `P9G-${runId}`); assert.ok(guard.body.attendance.history.some((row) => row.status === 'PRESENT'));
});

test('role-scoped reports paginate and export formula-safe filtered CSV', async () => {
  const clientSites = await api('GET', `/api/reports/sites?from=2026-01-01&to=2026-12-31`, { token: tokens.client });
  assert.equal(clientSites.response.status, 200); assert.deepEqual(clientSites.body.records.map((row) => row.site), [`P9 Own ${runId}`]);
  const supervisorSites = await api('GET', `/api/reports/sites?from=2026-01-01&to=2026-12-31`, { token: tokens.supervisor });
  assert.deepEqual(supervisorSites.body.records.map((row) => row.site), [`P9 Own ${runId}`]);
  const guardEmployees = await api('GET', `/api/reports/employees?from=2026-01-01&to=2026-12-31&pageSize=10`, { token: tokens.guard });
  assert.equal(guardEmployees.response.status, 200); assert.deepEqual(guardEmployees.body.records.map((row) => row.name), ['=Phase9 Guard Formula']);
  const csv = await api('GET', `/api/reports/employees/export?from=2026-01-01&to=2026-12-31`, { token: tokens.guard });
  assert.equal(csv.response.status, 200); assert.match(csv.response.headers.get('content-type'), /text\/csv/); assert.match(csv.body, /"'=Phase9 Guard Formula"/);
  const denied = await api('GET', `/api/reports/invoices?from=2026-01-01&to=2026-12-31`, { token: tokens.guard }); assert.equal(denied.response.status, 403);
});
