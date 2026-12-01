import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ArrowRight, CircleDollarSign, FileText, TrendingDown, TrendingUp } from 'lucide-react'
import { getApiErrorMessage } from '../api/client.js'
import { getMySalaries, getPayrollSummary } from '../api/payrollApi.js'
import { useAuth } from '../auth/useAuth.js'
import { formatInr } from '../utils/currency.js'

const monthNow = new Date().toISOString().slice(0, 7)
const adminRoles = ['ADMIN', 'SUPER_ADMIN']

function Metric({ label, value, icon: Icon, detail }) {
  return <article className="metric-card"><div className="metric-heading"><span>{label}</span><span className="metric-icon"><Icon size={19} /></span></div><strong className="metric-value">{value}</strong><div className="metric-detail">{detail}</div></article>
}

export default function PayrollDashboardPage() {
  const { user } = useAuth()
  const isAdmin = adminRoles.includes(user.role)
  const [month, setMonth] = useState(monthNow)
  const [summary, setSummary] = useState(null)
  const [mySalaries, setMySalaries] = useState([])
  const [loadedKey, setLoadedKey] = useState('')
  const [error, setError] = useState('')
  const requestKey = `${isAdmin}:${month}`

  useEffect(() => {
    let active = true
    const request = isAdmin ? getPayrollSummary({ month }) : getMySalaries({ month })
    request.then((data) => {
      if (!active) return
      setError('')
      if (isAdmin) setSummary(data)
      else setMySalaries(data.salaries ?? [])
    }).catch((err) => { if (active) setError(getApiErrorMessage(err, 'Unable to load salary information.')) })
      .finally(() => { if (active) setLoadedKey(requestKey) })
    return () => { active = false }
  }, [isAdmin, month, requestKey])
  const loading = loadedKey !== requestKey

  return <main className="directory-page payroll-page">
    <header className="directory-heading"><div><p className="eyebrow">PAYROLL & COMPENSATION</p><h2>{isAdmin ? 'Payroll overview' : 'My salary'}</h2><p>{isAdmin ? 'Review payroll totals and employee salary records.' : 'View your salary statements and payment history.'}</p></div>
      <label className="payroll-period-field">Payroll month<input aria-label="Payroll month" type="month" value={month} onChange={(event) => setMonth(event.target.value)} /></label>
    </header>
    {error && <div className="directory-alert" role="alert">{error}</div>}
    {loading ? <section className="panel directory-message" role="status">Loading payroll information…</section> : (isAdmin ? (summary ? <>
      <section className="metric-grid">
        <Metric label="Salary records" value={summary.total_salary_records} icon={FileText} detail={`For ${summary.month.slice(0, 7)}`} />
        <Metric label="Total payroll" value={formatInr(summary.total_payroll)} icon={CircleDollarSign} detail="Net salary obligations" />
        <Metric label="Paid" value={formatInr(summary.total_paid)} icon={TrendingUp} detail="Completed payment records" />
        <Metric label="Outstanding" value={formatInr(summary.pending_amount)} icon={TrendingDown} detail="Remaining balance" />
      </section>
      <section className="panel payroll-chart-panel"><header className="dashboard-section-heading"><div><p className="eyebrow">ANNUAL TREND</p><h3>Monthly payroll totals</h3></div><Link className="table-link" to="/payroll/salaries">Salary records <ArrowRight size={15} /></Link></header>
        <div className="payroll-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={summary.monthly_trend}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="month" /><YAxis tickFormatter={(value) => `₹${Number(value) / 1000}k`} /><Tooltip formatter={(value) => formatInr(value)} /><Bar dataKey="payroll" name="Net payroll" fill="#3157a4" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer></div>
      </section>
      <section className="directory-table panel"><div className="directory-table-title"><h3>Employee payroll</h3><span>{summary.employee_totals.length} records</span></div><div className="table-scroll"><table><thead><tr><th>Employee</th><th>Net salary</th><th>Paid</th><th>Status</th></tr></thead><tbody>{summary.employee_totals.length ? summary.employee_totals.map((employee) => <tr key={employee.employee_code}><td><strong>{employee.name}</strong><small>{employee.employee_code}</small></td><td>{formatInr(employee.net_salary)}</td><td>{formatInr(employee.paid_amount)}</td><td><span className={`status-pill status-${employee.status.toLowerCase().replaceAll('_', '-')}`}>{employee.status}</span></td></tr>) : <tr><td className="directory-message" colSpan="4">No payroll records exist for this month.</td></tr>}</tbody></table></div></section>
      <div className="payroll-actions"><Link className="primary-button" to="/payroll/generate">Generate payroll</Link><Link className="secondary-button" to="/payroll/salaries">Manage salaries</Link></div>
    </> : null) : <>
      <div className="directory-alert" role="status">Salary figures reflect the payroll records created by your employer. Attendance adjustments and statutory deductions are not tracked by the current payroll schema.</div>
      <section className="directory-table panel"><div className="directory-table-title"><h3>My salary statements</h3><span>{mySalaries.length} records</span></div><div className="table-scroll"><table><thead><tr><th>Month</th><th>Base salary</th><th>Gross</th><th>Paid</th><th>Outstanding</th><th>Status</th><th></th></tr></thead><tbody>{mySalaries.length ? mySalaries.map((salary) => <tr key={salary.id}><td>{salary.salary_month.slice(0, 7)}</td><td>{formatInr(salary.base_salary)}</td><td>{formatInr(salary.gross_salary)}</td><td>{formatInr(salary.paid_amount)}</td><td>{formatInr(salary.outstanding_amount)}</td><td><span className={`status-pill status-${salary.status.toLowerCase().replaceAll('_', '-')}`}>{salary.status}</span></td><td><Link className="table-link" to={`/payroll/salaries/${salary.id}`}>View statement</Link></td></tr>) : <tr><td colSpan="7" className="directory-message">No salary statement is available for this month.</td></tr>}</tbody></table></div><footer className="payroll-table-footer"><Link className="table-link" to="/payroll/salaries">View salary history <ArrowRight size={15} /></Link></footer></section>
    </>) }
  </main>
}
