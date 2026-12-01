import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Search, WalletCards } from 'lucide-react'
import { getApiErrorMessage } from '../api/client.js'
import { getMySalaries, getSalaries } from '../api/payrollApi.js'
import { useAuth } from '../auth/useAuth.js'
import { formatInr } from '../utils/currency.js'

const admins = ['ADMIN', 'SUPER_ADMIN']

export default function SalaryListPage() {
  const { user } = useAuth()
  const [searchParams] = useSearchParams()
  const [month, setMonth] = useState(searchParams.get('month') || '')
  const [status, setStatus] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [data, setData] = useState({ salaries: [], pagination: { total: 0, totalPages: 0 } })
  const [loadedKey, setLoadedKey] = useState('')
  const [error, setError] = useState('')
  const isAdmin = admins.includes(user.role)
  const requestKey = `${isAdmin}:${month}:${status}:${search}:${page}`

  useEffect(() => {
    let active = true
    const params = { month: month || undefined, status: status || undefined, search: search || undefined, page, pageSize: 20 }
    const request = isAdmin ? getSalaries(params) : getMySalaries(params)
    request.then((result) => { if (active) { setData(result); setError('') } })
      .catch((err) => { if (active) setError(getApiErrorMessage(err, 'Unable to load salary records.')) })
      .finally(() => { if (active) setLoadedKey(requestKey) })
    return () => { active = false }
  }, [isAdmin, month, status, search, page, requestKey])
  const loading = loadedKey !== requestKey

  return <main className="directory-page"><header className="directory-heading"><div><p className="eyebrow">PAYROLL RECORDS</p><h2>{isAdmin ? 'Salary management' : 'Salary history'}</h2><p>{isAdmin ? 'Review employee pay statements and process approved salary payments.' : 'Your salary statements and payment status.'}</p></div>{isAdmin && <Link className="primary-button" to="/payroll/generate">Generate payroll</Link>}</header>
    <section className="directory-toolbar panel"><label className="directory-search"><Search size={17} /><input aria-label="Search employee name or code" placeholder="Search employee name or code" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1) }} /></label><label>Month<input aria-label="Filter by payroll month" type="month" value={month} onChange={(event) => { setMonth(event.target.value); setPage(1) }} /></label><label>Status<select aria-label="Filter by salary status" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1) }}><option value="">All statuses</option>{['DRAFT', 'APPROVED', 'PARTIALLY_PAID', 'PAID'].map((value) => <option key={value}>{value}</option>)}</select></label></section>
    {error && <div className="directory-alert" role="alert">{error}</div>}
    <section className="directory-table panel"><div className="directory-table-title"><h3>{isAdmin ? 'Employee salaries' : 'My salary records'}</h3><span>{data.pagination.total} records</span></div><div className="table-scroll"><table><thead><tr>{isAdmin && <th>Employee</th>}<th>Payroll month</th><th>Base</th><th>Gross</th><th>Net</th><th>Paid</th><th>Outstanding</th><th>Status</th><th></th></tr></thead><tbody>{loading ? <tr><td colSpan={isAdmin ? 9 : 8} className="directory-message">Loading salary records…</td></tr> : data.salaries.length ? data.salaries.map((salary) => <tr key={salary.id}>{isAdmin && <td><strong>{salary.employee.name}</strong><small>{salary.employee.employee_code}</small></td>}<td>{salary.salary_month.slice(0, 7)}</td><td>{formatInr(salary.base_salary)}</td><td>{formatInr(salary.gross_salary)}</td><td>{formatInr(salary.net_salary)}</td><td>{formatInr(salary.paid_amount)}</td><td>{formatInr(salary.outstanding_amount)}</td><td><span className={`status-pill status-${salary.status.toLowerCase().replaceAll('_', '-')}`}>{salary.status}</span></td><td><Link className="table-link" to={`/payroll/salaries/${salary.id}`}>Details</Link></td></tr>) : <tr><td colSpan={isAdmin ? 9 : 8} className="directory-message"><WalletCards size={22} /><strong>No salary records found</strong><span>Records for your selected filters will appear here.</span></td></tr>}</tbody></table></div><footer className="directory-pagination"><span>Page {page} of {data.pagination.totalPages || 1}</span><div><button className="secondary-button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</button><button className="secondary-button" disabled={page >= data.pagination.totalPages} onClick={() => setPage((value) => value + 1)}>Next</button></div></footer></section>
  </main>
}
