import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, CircleDollarSign } from 'lucide-react'
import { getApiErrorMessage } from '../api/client.js'
import { approveSalary, getSalary, recordSalaryPayment, updateSalary } from '../api/payrollApi.js'
import { useAuth } from '../auth/useAuth.js'
import { formatInr } from '../utils/currency.js'

const admins = ['ADMIN', 'SUPER_ADMIN']
const dateText = (value) => value ? new Date(value).toLocaleString() : '—'

export default function SalaryDetailsPage() {
  const { salaryId } = useParams()
  const { user } = useAuth()
  const isAdmin = admins.includes(user.role)
  const [salary, setSalary] = useState(null)
  const [draft, setDraft] = useState({ overtime_amount: '0.00', deductions: '0.00' })
  const [payment, setPayment] = useState({ amount: '', payment_method: 'BANK_TRANSFER', transaction_reference: '' })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const refresh = useCallback(async () => {
    const value = await getSalary(salaryId)
    setSalary(value)
    setDraft({ overtime_amount: value.overtime_amount, deductions: value.deductions })
  }, [salaryId])

  useEffect(() => {
    let active = true
    getSalary(salaryId).then((value) => { if (active) { setSalary(value); setDraft({ overtime_amount: value.overtime_amount, deductions: value.deductions }) } })
      .catch((err) => { if (active) setError(getApiErrorMessage(err, 'Unable to load this salary record.')) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [salaryId])

  async function saveDraft(event) {
    event.preventDefault(); setError(''); setNotice(''); setSaving(true)
    try { await updateSalary(salaryId, draft); await refresh(); setNotice('Draft salary updated.') }
    catch (err) { setError(getApiErrorMessage(err, 'Unable to update salary.')) }
    finally { setSaving(false) }
  }

  async function approve() {
    if (!window.confirm('Approve this salary record? Draft amounts will become locked.')) return
    setError(''); setNotice(''); setSaving(true)
    try { await approveSalary(salaryId); await refresh(); setNotice('Salary approved for manual payment recording.') }
    catch (err) { setError(getApiErrorMessage(err, 'Unable to approve salary.')) }
    finally { setSaving(false) }
  }

  async function submitPayment(event) {
    event.preventDefault(); setError(''); setNotice('')
    if (!window.confirm(`Record a completed payment of ${formatInr(payment.amount)}?`)) return
    setSaving(true)
    try { await recordSalaryPayment(salaryId, payment); setPayment({ amount: '', payment_method: 'BANK_TRANSFER', transaction_reference: '' }); await refresh(); setNotice('Payment recorded.') }
    catch (err) { setError(getApiErrorMessage(err, 'Unable to record payment.')) }
    finally { setSaving(false) }
  }

  if (loading) return <main className="directory-page"><section className="panel directory-message" role="status">Loading salary statement…</section></main>
  if (!salary) return <main className="directory-page"><div className="directory-alert" role="alert">{error || 'Salary record not found.'}</div><Link className="secondary-button" to="/payroll/salaries"><ArrowLeft size={16} />Back to salaries</Link></main>

  const values = [
    ['Payroll month', salary.salary_month.slice(0, 7)], ['Base salary', formatInr(salary.base_salary)],
    ['Overtime', formatInr(salary.overtime_amount)], ['Deductions', formatInr(salary.deductions)],
    ['Gross salary', formatInr(salary.gross_salary)], ['Net salary', formatInr(salary.net_salary)],
    ['Paid', formatInr(salary.paid_amount)], ['Outstanding', formatInr(salary.outstanding_amount)],
  ]

  return <main className="directory-page"><header className="directory-heading"><div><p className="eyebrow">SALARY STATEMENT</p><h2>{isAdmin ? salary.employee.name : 'My salary statement'}</h2><p>{isAdmin ? `${salary.employee.employee_code} · ` : ''}Payroll period {salary.salary_month.slice(0, 7)}</p></div><Link className="secondary-button" to="/payroll/salaries"><ArrowLeft size={16} />Salary history</Link></header>
    {error && <div className="directory-alert" role="alert">{error}</div>}{notice && <div className="directory-success" role="status">{notice}</div>}
    <section className="salary-statement-grid">{values.map(([label, value]) => <article className="panel salary-value-card" key={label}><span>{label}</span><strong>{value}</strong></article>)}</section>
    <section className="panel salary-payment-history"><div className="directory-table-title"><h3><CircleDollarSign size={19} />Payment history</h3><span>{salary.status.replaceAll('_', ' ')}</span></div><div className="table-scroll"><table><thead><tr><th>Date</th><th>Method</th><th>Reference</th><th>Amount</th><th>Status</th></tr></thead><tbody>{salary.payments.length ? salary.payments.map((item) => <tr key={item.id}><td>{dateText(item.payment_date)}</td><td>{item.payment_method.replaceAll('_', ' ')}</td><td>{item.transaction_reference || '—'}</td><td>{formatInr(item.amount)}</td><td>{item.status}</td></tr>) : <tr><td colSpan="5" className="directory-message">No payments recorded.</td></tr>}</tbody></table></div></section>
    {isAdmin && salary.status === 'DRAFT' && <section className="panel payroll-operation-panel"><h3>Update draft amounts</h3><p>Only overtime and deductions can be adjusted before approval.</p><form className="payroll-form-grid" onSubmit={saveDraft}><label className="field-label">Overtime amount<input type="number" min="0" step="0.01" required value={draft.overtime_amount} onChange={(event) => setDraft((current) => ({ ...current, overtime_amount: event.target.value }))} /></label><label className="field-label">Deductions<input type="number" min="0" step="0.01" required value={draft.deductions} onChange={(event) => setDraft((current) => ({ ...current, deductions: event.target.value }))} /></label><button className="secondary-button" disabled={saving}>Save draft</button><button type="button" className="primary-button" disabled={saving} onClick={approve}>Approve salary</button></form></section>}
    {isAdmin && ['APPROVED', 'PARTIALLY_PAID'].includes(salary.status) && <section className="panel payroll-operation-panel"><h3>Record manual payment</h3><p>Record a payment already processed outside SecureGuard. Card and banking credentials are never collected.</p><form className="payroll-form-grid" onSubmit={submitPayment}><label className="field-label">Amount<input type="number" min="0.01" max={salary.outstanding_amount} step="0.01" required value={payment.amount} onChange={(event) => setPayment((current) => ({ ...current, amount: event.target.value }))} /></label><label className="field-label">Payment method<select value={payment.payment_method} onChange={(event) => setPayment((current) => ({ ...current, payment_method: event.target.value }))}>{['BANK_TRANSFER', 'UPI', 'CASH', 'OTHER'].map((value) => <option key={value} value={value}>{value.replaceAll('_', ' ')}</option>)}</select></label><label className="field-label">Transaction reference (optional)<input maxLength="150" value={payment.transaction_reference} onChange={(event) => setPayment((current) => ({ ...current, transaction_reference: event.target.value }))} /></label><button className="primary-button" disabled={saving || Number(salary.outstanding_amount) <= 0}>Record payment</button></form></section>}
  </main>
}
