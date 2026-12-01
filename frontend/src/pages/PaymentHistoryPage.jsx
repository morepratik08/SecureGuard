import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CreditCard, WalletCards } from 'lucide-react'
import { getApiErrorMessage } from '../api/client.js'
import { getPayments } from '../api/invoiceApi.js'
import { formatInr } from '../utils/currency.js'

export default function PaymentHistoryPage() {
  const [payments, setPayments] = useState([]); const [loading, setLoading] = useState(true); const [error, setError] = useState('')
  useEffect(() => { let active = true; getPayments().then((result) => { if (active) setPayments(result.payments) }).catch((err) => { if (active) setError(getApiErrorMessage(err, 'Unable to load payment history.')) }).finally(() => { if (active) setLoading(false) }); return () => { active = false } }, [])
  return <main className="directory-page invoice-page"><header className="directory-heading"><div><p className="eyebrow">CLIENT BILLING</p><h2>Payment history</h2><p>Provider payment records associated with invoices.</p></div><Link className="secondary-button" to="/invoices">Invoices</Link></header>{error && <div className="directory-alert" role="alert">{error}</div>}
    <section className="directory-table panel"><div className="directory-table-title"><h3><CreditCard size={18} /> Payments</h3><span>{payments.length} records</span></div><div className="table-scroll"><table><thead><tr><th>Invoice</th><th>Date</th><th>Amount</th><th>Method</th><th>Status</th><th></th></tr></thead><tbody>{loading ? <tr><td colSpan="6" className="directory-message">Loading payments…</td></tr> : payments.length ? payments.map((payment) => <tr key={payment.id}><td>{payment.invoice_number}</td><td>{payment.paid_at || payment.created_at || '—'}</td><td>{formatInr(payment.amount)}</td><td>{payment.payment_method || '—'}</td><td>{payment.status}</td><td><Link className="table-link" to={`/invoices/${payment.invoice_id}`}>Invoice</Link></td></tr>) : <tr><td colSpan="6" className="directory-message"><WalletCards size={22} /><strong>No payments found</strong><span>Payment history appears here once a payment order is started.</span></td></tr>}</tbody></table></div></section>
  </main>
}
