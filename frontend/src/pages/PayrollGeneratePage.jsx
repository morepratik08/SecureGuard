import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, CircleAlert } from 'lucide-react'
import { getApiErrorMessage } from '../api/client.js'
import { generatePayroll } from '../api/payrollApi.js'

const currentMonth = new Date().toISOString().slice(0, 7)

export default function PayrollGeneratePage() {
  const [month, setMonth] = useState(currentMonth)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function submit(event) {
    event.preventDefault(); setError(''); setResult(null)
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) { setError('Choose a valid payroll month.'); return }
    if (!window.confirm(`Generate draft payroll records for ${month}? Existing employee-month records will be skipped.`)) return
    setLoading(true)
    try { setResult(await generatePayroll(month)) } catch (err) { setError(getApiErrorMessage(err, 'Unable to generate payroll.')) } finally { setLoading(false) }
  }

  return <main className="directory-page"><header className="directory-heading"><div><p className="eyebrow">PAYROLL PROCESSING</p><h2>Generate monthly payroll</h2><p>Creates draft salary entries for active and on-leave guards from their current base salary.</p></div><Link className="secondary-button" to="/payroll"><ArrowLeft size={16} />Back to payroll</Link></header>
    <div className="directory-alert" role="note"><CircleAlert size={18} /> The current schema has no approved attendance, leave, tax, PF, ESI, or allowance calculation rules. Generation uses base salary only; overtime and deductions start at ₹0.00 and can be edited while the record is a draft.</div>
    <form className="panel payroll-generate-form" onSubmit={submit}><label className="field-label">Payroll month<input aria-label="Payroll month" type="month" required value={month} onChange={(event) => setMonth(event.target.value)} /></label><button className="primary-button" disabled={loading}>{loading ? 'Generating…' : 'Generate draft payroll'}</button></form>
    {error && <div className="directory-alert" role="alert">{error}</div>}
    {result && <section className="panel payroll-result" role="status"><h3>Payroll generation complete</h3><p>Period: <strong>{result.month.slice(0, 7)}</strong></p><p>Eligible guards: {result.eligible_guards} · Created: {result.created} · Existing records skipped: {result.skipped}</p><Link className="table-link" to={`/payroll/salaries?month=${result.month.slice(0, 7)}`}>Review salary records</Link></section>}
  </main>
}
