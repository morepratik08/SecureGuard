import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { FileText, Plus, Search, WalletCards } from 'lucide-react'
import { getApiErrorMessage } from '../api/client.js'
import { getInvoiceSummary, getInvoices } from '../api/invoiceApi.js'
import { useAuth } from '../auth/useAuth.js'
import { formatInr } from '../utils/currency.js'

const admins = ['SUPER_ADMIN', 'ADMIN']
const statuses = ['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED']
export default function InvoiceListPage() {
  const { user } = useAuth(); const isAdmin = admins.includes(user.role)
  const [search, setSearch] = useState(''); const [status, setStatus] = useState(''); const [page, setPage] = useState(1)
  const [data, setData] = useState({ invoices: [], pagination: { total: 0, totalPages: 0 } }); const [summary, setSummary] = useState(null)
  const [loadedKey, setLoadedKey] = useState(''); const [error, setError] = useState('')
  const requestKey = `${search}:${status}:${page}`
  useEffect(() => { let active = true
    Promise.all([getInvoices({ search: search || undefined, status: status || undefined, page, pageSize: 20 }), getInvoiceSummary()])
      .then(([result, totals]) => { if (active) { setData(result); setSummary(totals.summary); setError('') } })
      .catch((err) => { if (active) setError(getApiErrorMessage(err, 'Unable to load invoices.')) })
      .finally(() => { if (active) setLoadedKey(requestKey) })
    return () => { active = false }
  }, [search, status, page, requestKey])
  const loading = loadedKey !== requestKey
  return <main className="directory-page invoice-page"><header className="directory-heading"><div><p className="eyebrow">CLIENT BILLING</p><h2>{isAdmin ? 'Invoice dashboard' : 'My invoices'}</h2><p>{isAdmin ? 'Create invoices and track client balances and payments.' : 'View your organization’s invoices and payment status.'}</p></div><div className="directory-heading-actions">{isAdmin && <Link className="primary-button" to="/invoices/new"><Plus size={17} /> Create invoice</Link>}<Link className="secondary-button" to="/invoices/payments">Payment history</Link></div></header>
    {summary && <section className="invoice-summary-grid"><Metric label="Invoices" value={summary.count} /><Metric label="Total billed" value={formatInr(summary.total)} /><Metric label="Paid" value={formatInr(summary.paid)} /><Metric label="Outstanding" value={formatInr(summary.outstanding)} /></section>}
    <section className="directory-toolbar panel"><label className="directory-search"><Search size={17} /><input aria-label="Search invoices" placeholder="Search invoice or client" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} /></label><label>Status<select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }}><option value="">All statuses</option>{statuses.map((value) => <option key={value}>{value}</option>)}</select></label></section>
    {error && <div className="directory-alert" role="alert">{error}</div>}
    <section className="directory-table panel"><div className="directory-table-title"><h3>Invoices</h3><span>{data.pagination.total} records</span></div><div className="table-scroll"><table><thead><tr><th>Invoice</th>{isAdmin && <th>Client</th>}<th>Issue date</th><th>Due date</th><th>Total</th><th>Outstanding</th><th>Status</th><th></th></tr></thead><tbody>
      {loading ? <tr><td colSpan={isAdmin ? 8 : 7} className="directory-message">Loading invoices…</td></tr> : data.invoices.length ? data.invoices.map((invoice) => <tr key={invoice.id}><td><strong>{invoice.invoice_number}</strong></td>{isAdmin && <td>{invoice.client.company_name}</td>}<td>{invoice.issue_date}</td><td>{invoice.due_date}</td><td>{formatInr(invoice.total_amount)}</td><td>{formatInr(invoice.outstanding_amount)}</td><td><span className={`status-pill status-${invoice.status.toLowerCase().replaceAll('_', '-')}`}>{invoice.status.replaceAll('_', ' ')}</span></td><td><Link className="table-link" to={`/invoices/${invoice.id}`}>Details</Link></td></tr>) : <tr><td colSpan={isAdmin ? 8 : 7} className="directory-message"><FileText size={22} /><strong>No invoices found</strong><span>Invoices will appear here when available.</span></td></tr>}
    </tbody></table></div><footer className="directory-pagination"><span>Page {page} of {data.pagination.totalPages || 1}</span><div><button className="secondary-button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button><button className="secondary-button" disabled={page >= data.pagination.totalPages} onClick={() => setPage((p) => p + 1)}>Next</button></div></footer></section>
  </main>
}
function Metric({ label, value }) { return <article className="panel invoice-metric"><span>{label}</span><strong>{value}</strong><WalletCards size={18} /></article> }
