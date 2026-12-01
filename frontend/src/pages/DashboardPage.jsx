import { useEffect, useMemo, useState } from 'react'
import { Activity, Building2, CalendarCheck, CalendarClock, CircleDollarSign, ClipboardCheck, FileText, MapPin, ShieldAlert, Users, WalletCards } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Link } from 'react-router-dom'
import { getApiErrorMessage } from '../api/client.js'
import { getDashboard } from '../api/dashboardApi.js'
import { useAuth } from '../auth/useAuth.js'
import { formatInr } from '../utils/currency.js'

const shortDate = (date) => date ? new Date(`${date.slice(0, 10)}T00:00:00Z`).toLocaleDateString() : '—'
function initialRange() { const today = new Date(); const from = new Date(today); const to = new Date(today); from.setUTCDate(from.getUTCDate() - 30); to.setUTCDate(to.getUTCDate() + 30); return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) } }
function Metric({ label, value, icon: Icon, detail }) { return <article className="metric-card analytics-metric"><div className="metric-heading"><span>{label}</span><span className="metric-icon"><Icon size={19} /></span></div><strong className="metric-value">{value ?? 0}</strong>{detail && <span className="metric-detail">{detail}</span>}</article> }
function EmptyChart({ children = 'No records for this date range.' }) { return <div className="analytics-empty">{children}</div> }
function Panel({ title, children, action }) { return <section className="panel analytics-panel"><header className="dashboard-section-heading"><div><p className="eyebrow">SECUREGUARD ANALYTICS</p><h3>{title}</h3></div>{action}</header>{children}</section> }
function fmtCount(value) { return Number(value ?? 0).toLocaleString('en-IN') }

export default function DashboardPage() {
  const { user } = useAuth(); const defaultRange = useMemo(() => initialRange(), [])
  const [from, setFrom] = useState(defaultRange.from); const [to, setTo] = useState(defaultRange.to)
  const [applied, setApplied] = useState(defaultRange); const [data, setData] = useState(null); const [error, setError] = useState(''); const [loadedKey, setLoadedKey] = useState('')
  const requestKey = `${user.role}:${applied.from}:${applied.to}`
  useEffect(() => { let active = true
    getDashboard(user.role, applied).then((result) => { if (active) { setData(result); setError('') } }).catch((err) => { if (active) { setData(null); setError(getApiErrorMessage(err, 'Unable to load dashboard data.')) } }).finally(() => { if (active) setLoadedKey(requestKey) })
    return () => { active = false }
  }, [user.role, applied, requestKey])
  const loading = loadedKey !== requestKey
  const title = { SUPER_ADMIN: 'Executive overview', ADMIN: 'Operations overview', SUPERVISOR: 'Site operations', GUARD: 'My workforce dashboard', CLIENT: 'Organization overview' }[user.role]
  function applyFilters(event) { event.preventDefault(); setApplied({ from, to }) }

  return <main className="dashboard-page analytics-dashboard"><header className="welcome-row"><div><p className="eyebrow">SECUREGUARD · {user.role.replaceAll('_', ' ')}</p><h2>{title}</h2><p className="welcome-subtitle">Live operational information available to your account.</p></div>{user.role === 'CLIENT' ? <Link to="/invoices" className="secondary-button">View invoices</Link> : user.role === 'GUARD' ? <Link to="/attendance" className="secondary-button">Open attendance</Link> : <Link to="/reports" className="secondary-button">Open reports</Link>}</header>
    <form className="panel analytics-filters" onSubmit={applyFilters}><label>From<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label><label>To<input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label><button className="primary-button" disabled={from > to}>Apply date range</button><span>{applied.from} – {applied.to}</span></form>
    {error && <div className="directory-alert" role="alert">{error}</div>}{loading ? <section className="analytics-loading" aria-live="polite">Loading dashboard metrics…</section> : null}
    {!loading && data && user.role === 'SUPER_ADMIN' && <AdminDashboard data={data} superAdmin />}
    {!loading && data && user.role === 'ADMIN' && <AdminDashboard data={data} />}
    {!loading && data && user.role === 'SUPERVISOR' && <SupervisorDashboard data={data} />}
    {!loading && data && user.role === 'GUARD' && <GuardDashboard data={data} />}
    {!loading && data && user.role === 'CLIENT' && <ClientDashboard data={data} />}
  </main>
}

function AdminDashboard({ data, superAdmin = false }) {
  const { workforce, clients, sites, assignments, attendance, leaves, payroll, invoices, incidents } = data
  const severity = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((name) => ({ name, incidents: incidents.by_severity?.[name] ?? 0 }))
  return <>
    <section className="metric-grid analytics-kpis"><Metric label="Employees" value={fmtCount(workforce.employees)} icon={Users} detail={`${fmtCount(workforce.active_employees)} active · ${fmtCount(workforce.inactive_employees)} inactive`} /><Metric label="Guards" value={fmtCount(workforce.guards)} icon={Users} detail={`${fmtCount(workforce.active_guards)} active`} /><Metric label="Supervisors" value={fmtCount(workforce.supervisors)} icon={ClipboardCheck} detail={`${fmtCount(workforce.supervisor_status?.ACTIVE)} active`} /><Metric label="Active clients" value={fmtCount(clients.active)} icon={Building2} detail={`${fmtCount(clients.inactive)} inactive`} /><Metric label="Active sites" value={fmtCount(sites.active)} icon={MapPin} detail={`${fmtCount(sites.inactive)} inactive`} /><Metric label="Active assignments" value={fmtCount(assignments.active)} icon={CalendarCheck} /><Metric label="Attendance records" value={fmtCount(attendance.total)} icon={Activity} detail={`Present ${attendance.by_status?.PRESENT ?? 0} · Absent ${attendance.by_status?.ABSENT ?? 0} · Late ${attendance.by_status?.LATE ?? 0}`} /><Metric label="Needs verification" value={fmtCount(data.pending_attendance_verification)} icon={ClipboardCheck} /><Metric label="Pending leave" value={fmtCount(leaves.pending)} icon={CalendarClock} detail={`${fmtCount(leaves.total)} requests in range`} /><Metric label="Open incidents" value={fmtCount(Object.entries(incidents.by_status ?? {}).filter(([status]) => !['RESOLVED', 'CLOSED'].includes(status)).reduce((n, [, count]) => n + count, 0))} icon={ShieldAlert} detail="Selected date range" /></section>
    <section className="analytics-chart-grid"><Panel title="Attendance trend">{attendance.trend?.length ? <div className="analytics-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={attendance.trend}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="date" tickFormatter={(value) => value.slice(5)} /><YAxis allowDecimals={false} /><Tooltip /><Legend /><Line dataKey="PRESENT" stroke="#2d8b60" strokeWidth={2} dot={false} /><Line dataKey="ABSENT" stroke="#c34f58" strokeWidth={2} dot={false} /><Line dataKey="LATE" stroke="#d2932f" strokeWidth={2} dot={false} /></LineChart></ResponsiveContainer></div> : <EmptyChart />}</Panel>
      <Panel title="Incidents by severity">{severity.some((row) => row.incidents > 0) ? <div className="analytics-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={severity}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="name" /><YAxis allowDecimals={false} /><Tooltip /><Bar dataKey="incidents" fill="#3157a4" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer></div> : <EmptyChart />}</Panel></section>
    <section className="metric-grid analytics-financial"><Metric label="Net payroll obligations" value={formatInr(payroll.net_salary_total)} icon={WalletCards} detail={`${formatInr(payroll.total_paid)} paid · ${formatInr(payroll.outstanding_estimate)} outstanding`} /><Metric label="Salary paid in range" value={formatInr(payroll.paid_in_range)} icon={CircleDollarSign} /><Metric label="Invoice total" value={formatInr(invoices.total)} icon={FileText} detail={`${fmtCount(invoices.count)} invoices · ${formatInr(invoices.total_paid)} paid`} /><Metric label="Invoice outstanding" value={formatInr(invoices.outstanding_estimate)} icon={CircleDollarSign} detail={`${formatInr(invoices.paid_in_range)} paid in range`} /></section>
    {superAdmin && <ActivityTable entries={data.recent_activity} title="Recent system activity" />}
    {!superAdmin && <ActivityTable entries={data.recent_activity} title="Recent employee and site activity" />}
    <IncidentTable rows={incidents.recent} />
  </>
}

function SupervisorDashboard({ data }) {
  const statuses = Object.entries(data.attendance.by_status ?? {}).map(([name, value]) => ({ name, value }))
  return <>
    <section className="metric-grid analytics-kpis"><Metric label="Assigned sites" value={fmtCount(data.sites.length)} icon={MapPin} /><Metric label="Upcoming assignments" value={fmtCount(data.assignments.length)} icon={CalendarCheck} /><Metric label="Absent guards" value={fmtCount(data.attendance.absent)} icon={Activity} /><Metric label="Pending verification" value={fmtCount(data.attendance.pending_verification)} icon={ClipboardCheck} /><Metric label="Pending leave requests" value={fmtCount(data.pending_leaves)} icon={CalendarClock} /><Metric label="Incidents" value={fmtCount(data.incidents.length)} icon={ShieldAlert} /></section>
    <section className="analytics-chart-grid"><Panel title="Attendance by status">{statuses.length ? <div className="analytics-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={statuses}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="name" /><YAxis allowDecimals={false} /><Tooltip /><Bar dataKey="value" name="Records" fill="#3157a4" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer></div> : <EmptyChart />}</Panel><Panel title="Assigned site coverage">{data.sites.length ? <div className="analytics-card-list">{data.sites.map((site) => <article key={site.id}><strong>{site.name}</strong><span>{site.deployed_guards} / {site.required_guards} guards deployed · {site.status}</span></article>)}</div> : <EmptyChart>There are no sites assigned to this supervisor.</EmptyChart>}</Panel></section>
    <AssignmentsTable rows={data.assignments} />
    <IncidentTable rows={data.incidents} />
    <ActivityTable entries={data.recent_activity} title="Recent site activity" />
  </>
}

function GuardDashboard({ data }) {
  const statuses = data.attendance.by_status ?? {}; const current = data.assignments.filter((row) => row.today)
  return <>
    <section className="panel guard-profile-summary"><div><p className="eyebrow">PERSONAL PROFILE</p><h3>{data.profile?.name ?? 'Guard profile'}</h3><span>{data.profile?.employee_code} · {data.profile?.employment_status}</span></div><div><span>{data.profile?.email}</span><span>{data.profile?.phone || 'No phone on file'}</span></div></section>
    <section className="metric-grid analytics-kpis"><Metric label="Current shifts" value={fmtCount(current.length)} icon={CalendarCheck} /><Metric label="Present this month" value={fmtCount(statuses.PRESENT)} icon={Activity} /><Metric label="Absent this month" value={fmtCount(statuses.ABSENT)} icon={ShieldAlert} /><Metric label="Leave requests" value={fmtCount(data.leave_requests.length)} icon={CalendarClock} /></section>
    <section className="analytics-chart-grid"><Panel title="Today's and upcoming shifts">{data.assignments.length ? <div className="analytics-card-list">{data.assignments.map((row) => <article key={row.id}><strong>{row.shift.name} · {row.site.name}</strong><span>{row.shift.start_time.slice(0, 5)}–{row.shift.end_time.slice(0, 5)} · {shortDate(row.start_date)}{row.today ? ' · Today' : ''}</span></article>)}</div> : <EmptyChart>No current or upcoming assignments.</EmptyChart>}</Panel><Panel title="Leave request history"><SimpleRows rows={data.leave_requests.map((row) => ({ primary: `${shortDate(row.start_date)} – ${shortDate(row.end_date)}`, secondary: row.status }))} empty="No leave requests have been recorded." /></Panel></section>
    <section className="analytics-chart-grid"><Panel title="Recent salary statements"><SimpleRows rows={data.salaries.map((row) => ({ primary: `${shortDate(row.month)} · ${formatInr(row.net)}`, secondary: `${row.status} · outstanding ${formatInr(row.outstanding)}` }))} empty="No salary statements are available." action={<Link className="table-link" to="/payroll">Salary history</Link>} /></Panel><Panel title="Notifications"><SimpleRows rows={data.notifications.map((row) => ({ primary: row.title, secondary: row.message, suffix: row.is_read ? 'Read' : 'New' }))} empty="No notifications." /></Panel></section>
  </>
}

function ClientDashboard({ data }) {
  return <>
    <section className="panel client-org-card"><div><p className="eyebrow">ORGANIZATION</p><h3>{data.organization.company_name}</h3><span>{data.organization.status} · {data.organization.site_count} sites</span></div></section>
    <section className="metric-grid analytics-kpis"><Metric label="Sites" value={fmtCount(data.sites.length)} icon={MapPin} /><Metric label="Invoice total" value={formatInr(data.invoices.total)} icon={FileText} /><Metric label="Paid" value={formatInr(data.invoices.paid)} icon={CircleDollarSign} /><Metric label="Outstanding" value={formatInr(data.invoices.outstanding)} icon={WalletCards} /></section>
    <Panel title="Site workforce coverage">{data.sites.length ? <div className="analytics-site-grid">{data.sites.map((site) => <article className="panel" key={site.id}><div><strong>{site.name}</strong><span>{site.status}</span></div><p>{site.deployed_guard_count} / {site.required_guards} guards</p><div className="coverage-bar" aria-label={`${site.deployed_guard_count} guards deployed out of ${site.required_guards} required`}><span style={{ width: `${site.required_guards ? Math.min(100, site.deployed_guard_count / site.required_guards * 100) : 0}%` }} /></div>{site.guards.map((guard) => <small key={guard.employee_code}>{guard.name} · {guard.employee_code}</small>)}</article>)}</div> : <EmptyChart>No sites are assigned to this organization.</EmptyChart>}</Panel>
    <section className="analytics-chart-grid"><Panel title="Recent invoices" action={<Link className="table-link" to="/invoices">All invoices</Link>}><SimpleRows rows={data.invoices.recent.map((row) => ({ primary: `${row.invoice_number} · ${formatInr(row.total)}`, secondary: `${row.status} · outstanding ${formatInr(row.outstanding)}`, suffix: shortDate(row.due_date) }))} empty="No invoices are available." /></Panel><Panel title="Payment history" action={<Link className="table-link" to="/invoices/payments">All payments</Link>}><SimpleRows rows={data.payment_summary.history.map((row) => ({ primary: `${row.invoice_number} · ${formatInr(row.amount)}`, secondary: `${row.status} ${row.method}`.trim(), suffix: row.paid_at ? new Date(row.paid_at).toLocaleDateString() : '—' }))} empty="No payments are recorded." /></Panel></section>
    <IncidentTable rows={data.incidents} />
    <p className="analytics-footnote">Successful payments in selected range: {formatInr(data.payment_summary.successful_in_range)}.</p>
  </>
}

function ActivityTable({ entries = [], title }) { return <Panel title={title}><SimpleRows rows={entries.map((row) => ({ primary: `${row.action.replaceAll('_', ' ')} · ${row.entity_type || 'SYSTEM'}`, secondary: row.actor_name || 'Site activity', suffix: row.created_at ? new Date(row.created_at).toLocaleString() : '—' }))} empty="No recent activity is available." /></Panel> }
function AssignmentsTable({ rows = [] }) { return <Panel title="Upcoming shifts">{rows.length ? <div className="table-scroll"><table><thead><tr><th>Guard</th><th>Site</th><th>Shift</th><th>Start</th><th>End</th></tr></thead><tbody>{rows.map((row) => <tr key={row.id}><td>{row.guard_name} · {row.employee_code}</td><td>{row.site_name}</td><td>{row.shift_name}</td><td>{shortDate(row.start_date)}</td><td>{shortDate(row.end_date)}</td></tr>)}</tbody></table></div> : <EmptyChart>No upcoming assignments in this range.</EmptyChart>}</Panel> }
function IncidentTable({ rows = [] }) { return <Panel title="Recent incidents" action={<Link className="table-link" to="/incidents">Incident register</Link>}><SimpleRows rows={rows.map((row) => ({ primary: `${row.title} · ${row.severity}`, secondary: `${row.site_name} · ${row.status}`, suffix: row.incident_time ? new Date(row.incident_time).toLocaleString() : '—' }))} empty="No incidents were recorded in this date range." /></Panel> }
function SimpleRows({ rows = [], empty, action }) { return <>{action && <div className="analytics-inline-action">{action}</div>}{rows.length ? <div className="analytics-card-list">{rows.map((row, index) => <article key={`${row.primary}-${index}`}><div><strong>{row.primary}</strong>{row.secondary && <span>{row.secondary}</span>}</div>{row.suffix && <small>{row.suffix}</small>}</article>)}</div> : <EmptyChart>{empty}</EmptyChart>}</> }
