import { useEffect, useMemo, useState } from 'react'
import { Download, FileBarChart, Search } from 'lucide-react'
import { getApiErrorMessage } from '../api/client.js'
import { downloadReport, getReport } from '../api/dashboardApi.js'
import { useAuth } from '../auth/useAuth.js'

const optionsByRole = {
  SUPER_ADMIN: ['employees', 'attendance', 'sites', 'assignments', 'leaves', 'payroll', 'invoices', 'payments', 'incidents'],
  ADMIN: ['employees', 'attendance', 'sites', 'assignments', 'leaves', 'payroll', 'invoices', 'payments', 'incidents'],
  SUPERVISOR: ['employees', 'attendance', 'sites', 'assignments', 'leaves', 'incidents'],
  GUARD: ['employees', 'attendance', 'assignments', 'leaves', 'payroll', 'incidents'],
  CLIENT: ['attendance', 'sites', 'assignments', 'invoices', 'payments', 'incidents'],
}
const statuses = {
  employees: ['ACTIVE', 'INACTIVE'], attendance: ['PRESENT', 'ABSENT', 'LATE', 'HALF_DAY', 'ON_LEAVE'], sites: ['ACTIVE', 'INACTIVE'],
  assignments: ['ACTIVE', 'COMPLETED', 'CANCELLED'], leaves: ['PENDING', 'APPROVED', 'REJECTED'], payroll: ['DRAFT', 'APPROVED', 'PARTIALLY_PAID', 'PAID'],
  invoices: ['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED'], payments: ['CREATED', 'PENDING', 'SUCCESS', 'FAILED', 'REFUNDED'], incidents: ['OPEN', 'INVESTIGATING', 'RESOLVED', 'CLOSED'],
}
const titles = { employees: 'Employee report', attendance: 'Attendance report', sites: 'Site-wise workforce', assignments: 'Shift and assignment report', leaves: 'Leave report', payroll: 'Payroll report', invoices: 'Invoice report', payments: 'Payment report', incidents: 'Incident report' }
const daysAgo = (n) => { const date = new Date(); date.setUTCDate(date.getUTCDate() - n); return date.toISOString().slice(0, 10) }

export default function ReportsPage() {
  const { user } = useAuth(); const choices = optionsByRole[user.role] ?? []
  const [type, setType] = useState(choices[0] || 'employees'); const [from, setFrom] = useState(daysAgo(90)); const [to, setTo] = useState(new Date().toISOString().slice(0, 10))
  const [search, setSearch] = useState(''); const [status, setStatus] = useState(''); const [role, setRole] = useState(''); const [severity, setSeverity] = useState(''); const [clientId, setClientId] = useState(''); const [siteId, setSiteId] = useState(''); const [employeeId, setEmployeeId] = useState(''); const [page, setPage] = useState(1)
  const [report, setReport] = useState({ records: [], fields: [], pagination: { total: 0, totalPages: 0 } }); const [error, setError] = useState(''); const [exporting, setExporting] = useState(false); const [loadedKey, setLoadedKey] = useState('')
  const supports = (filter) => ({
    employeeId: ['employees', 'attendance', 'assignments', 'leaves', 'payroll', 'incidents'].includes(type),
    clientId: ['attendance', 'sites', 'assignments', 'invoices', 'payments', 'incidents'].includes(type),
    siteId: ['attendance', 'sites', 'assignments', 'leaves', 'incidents'].includes(type),
  })[filter]
  const requestKey = JSON.stringify([type, from, to, search, status, role, severity, clientId, siteId, employeeId, page])
  const params = useMemo(() => ({ from, to, search: search || undefined, status: status || undefined, role: role || undefined, severity: severity || undefined, clientId: clientId || undefined, siteId: siteId || undefined, employeeId: employeeId || undefined, page, pageSize: 25 }), [from, to, search, status, role, severity, clientId, siteId, employeeId, page])
  useEffect(() => { let active = true
    getReport(type, params).then((result) => { if (active) { setReport(result); setError('') } }).catch((err) => { if (active) { setReport({ records: [], fields: [], pagination: { total: 0, totalPages: 0 } }); setError(getApiErrorMessage(err, 'Unable to load report.')) } }).finally(() => { if (active) setLoadedKey(requestKey) })
    return () => { active = false }
  }, [requestKey, type, params])
  const loading = loadedKey !== requestKey
  async function exportCsv() { setExporting(true); setError(''); try { await downloadReport(type, params) } catch (err) { setError(getApiErrorMessage(err, 'Unable to export this report.')) } finally { setExporting(false) } }
  function changeType(value) { setType(value); setPage(1); setStatus(''); setRole(''); setSeverity(''); setClientId(''); setSiteId(''); setEmployeeId('') }
  return <main className="directory-page reports-page"><header className="directory-heading"><div><p className="eyebrow">ANALYTICS</p><h2>Reports</h2><p>Filtered reporting is limited to the data your account is authorized to access.</p></div><button type="button" className="primary-button" disabled={exporting || loading} onClick={exportCsv}><Download size={16} /> {exporting ? 'Preparing…' : 'Export CSV'}</button></header>
    <section className="panel report-filters"><label>Report<select value={type} onChange={(event) => changeType(event.target.value)}>{choices.map((choice) => <option key={choice} value={choice}>{titles[choice]}</option>)}</select></label><label>From<input type="date" value={from} onChange={(event) => { setFrom(event.target.value); setPage(1) }} /></label><label>To<input type="date" value={to} onChange={(event) => { setTo(event.target.value); setPage(1) }} /></label><label className="report-search"><Search size={16} /><input aria-label="Search report" placeholder="Search report" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1) }} /></label>
      {statuses[type] && <label>Status<select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1) }}><option value="">All statuses</option>{statuses[type].map((value) => <option key={value}>{value}</option>)}</select></label>}
      {type === 'employees' && <label>Role<select value={role} onChange={(event) => { setRole(event.target.value); setPage(1) }}><option value="">All employees</option>{['SUPERVISOR', 'GUARD'].map((value) => <option key={value}>{value}</option>)}</select></label>}
      {type === 'incidents' && <label>Severity<select value={severity} onChange={(event) => { setSeverity(event.target.value); setPage(1) }}><option value="">All severities</option>{['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((value) => <option key={value}>{value}</option>)}</select></label>}
      {supports('employeeId') && <label>Employee user ID<input inputMode="numeric" value={employeeId} onChange={(event) => { setEmployeeId(event.target.value); setPage(1) }} placeholder="Optional" /></label>}
      {supports('clientId') && user.role !== 'CLIENT' && <label>Client profile ID<input inputMode="numeric" value={clientId} onChange={(event) => { setClientId(event.target.value); setPage(1) }} placeholder="Optional" /></label>}
      {supports('siteId') && <label>Site ID<input inputMode="numeric" value={siteId} onChange={(event) => { setSiteId(event.target.value); setPage(1) }} placeholder="Optional" /></label>}
    </section>
    {error && <div className="directory-alert" role="alert">{error}</div>}
    <section className="directory-table panel"><div className="directory-table-title"><h3><FileBarChart size={18} /> {titles[type]}</h3><span>{report.pagination.total} records</span></div><div className="table-scroll"><table><thead><tr>{report.fields.map((field) => <th key={field}>{field.replaceAll('_', ' ')}</th>)}</tr></thead><tbody>{loading ? <tr><td colSpan={report.fields.length || 1} className="directory-message">Loading report…</td></tr> : report.records.length ? report.records.map((record, index) => <tr key={record.id || `${index}-${record.invoice_number || record.date || record.title || type}`}>{report.fields.map((field) => <td key={field}>{record[field] === null || record[field] === undefined || record[field] === '' ? '—' : String(record[field]).replaceAll('_', ' ')}</td>)}</tr>) : <tr><td colSpan={report.fields.length || 1} className="directory-message">No records match these filters.</td></tr>}</tbody></table></div><footer className="directory-pagination"><span>Page {page} of {report.pagination.totalPages || 1} · Maximum 5,000 rows per CSV export</span><div><button className="secondary-button" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)}>Previous</button><button className="secondary-button" disabled={page >= report.pagination.totalPages || loading} onClick={() => setPage((value) => value + 1)}>Next</button></div></footer></section>
  </main>
}
