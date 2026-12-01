import { useEffect, useState } from 'react'
import { apiClient, getApiErrorMessage } from '../api/client.js'
import { useAuth } from '../auth/useAuth.js'

export default function OperationsPage({ route }) {
  const { user } = useAuth()
  const payroll = route.path === '/payroll'
  const invoices = route.path === '/invoices'
  const admin = ['ADMIN', 'SUPER_ADMIN'].includes(user.role)
  const [data, setData] = useState(null)
  const [page, setPage] = useState(1)
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let active = true
    apiClient.get(route.path, { params: { page } }).then(({ data }) => {
      if (active) setData(data)
    }).catch((error) => {
      if (active) setError(getApiErrorMessage(error, 'Unable to load records.'))
    })
    return () => { active = false }
  }, [route.path, page, revision])

  async function save(method, path, fields, form) {
    setSaving(true)
    setError('')
    try {
      await apiClient[method](path, fields)
      form?.reset()
      setRevision((value) => value + 1)
    } catch (error) {
      setError(getApiErrorMessage(error, 'Unable to save changes.'))
    } finally {
      setSaving(false)
    }
  }

  return <main className="directory-page">
    <header className="directory-heading"><h2>{route.label}</h2></header>
    {error && <div className="directory-alert" role="alert">{error}</div>}
    {payroll && admin && <form className="panel directory-toolbar" onSubmit={(event) => {
      event.preventDefault()
      const form = event.currentTarget
      save('post', '/payroll', Object.fromEntries(new FormData(form)), form)
    }}>
      <label>Guard employee code <input name="employeeCode" maxLength={30} required /></label>
      <label>Salary month <input name="month" type="month" required /></label>
      <label>Overtime amount <input name="overtime" type="number" min="0" step="0.01" defaultValue="0" required /></label>
      <label>Deductions <input name="deductions" type="number" min="0" step="0.01" defaultValue="0" required /></label>
      <button className="primary-button" disabled={saving}>Create draft</button>
    </form>}
    {invoices && admin && <form className="panel directory-toolbar" onSubmit={(event) => {
      event.preventDefault()
      const form = event.currentTarget
      const { description, quantity, unitPrice, ...fields } = Object.fromEntries(new FormData(form))
      save('post', '/invoices', { ...fields, items: [{ description, quantity: Number(quantity), unitPrice }] }, form)
    }}>
      <label>Client ID <input name="clientId" inputMode="numeric" required /></label>
      <label>Issue date <input name="issueDate" type="date" required /></label>
      <label>Due date <input name="dueDate" type="date" required /></label>
      <label>Service description <input name="description" maxLength={255} required /></label>
      <label>Quantity <input name="quantity" type="number" min="1" max="100000" defaultValue="1" required /></label>
      <label>Unit price <input name="unitPrice" type="number" min="0" step="0.01" required /></label>
      <label>Tax amount <input name="tax" type="number" min="0" step="0.01" defaultValue="0" required /></label>
      <button className="primary-button" disabled={saving}>Create invoice draft</button>
    </form>}
    {!data && !error && <p role="status">Loading records…</p>}
    {payroll && data && <section className="panel directory-table">
      <div className="table-scroll"><table>
        <thead><tr><th>Guard</th><th>Month</th><th>Gross</th><th>Net</th><th>Status</th><th>Payment</th></tr></thead>
        <tbody>{data.salaries.map((row) => <tr key={row.id}>
          <td>{row.guards.employee_code}</td><td>{row.salary_month.slice(0, 7)}</td>
          <td>{row.gross_salary}</td><td>{row.net_salary}</td><td>{row.status}</td>
          <td>{row.salary_payments.map((payment, index) => <div key={index}>{payment.amount} · {payment.payment_method} · {payment.payment_date.slice(0, 10)}</div>)}
            {admin && row.status === 'DRAFT' && <button className="secondary-button" disabled={saving} onClick={() => save('patch', '/payroll/' + row.id, { action: 'approve' })}>Approve</button>}
            {admin && row.status === 'APPROVED' && <form onSubmit={(event) => {
              event.preventDefault()
              save('patch', '/payroll/' + row.id, { action: 'record-payment', method: new FormData(event.currentTarget).get('method') })
            }}>
              <select name="method" aria-label="Payment method" required>
                <option value="">Payment method</option><option value="BANK_TRANSFER">Bank transfer</option><option value="UPI">UPI</option><option value="CASH">Cash</option><option value="OTHER">Other</option>
              </select>
              <button className="secondary-button" disabled={saving}>Record payment</button>
            </form>}
          </td>
        </tr>)}</tbody>
      </table></div>
      {data.salaries.length === 0 && <p className="directory-message">No salary records.</p>}
    </section>}
    {invoices && data && <section className="panel directory-table">
      <div className="table-scroll"><table>
        <thead><tr><th>Invoice</th><th>Client</th><th>Issue date</th><th>Due date</th><th>Total</th><th>Status</th></tr></thead>
        <tbody>{data.invoices.map((row) => <tr key={row.id}>
          <td><details><summary>{row.invoice_number}</summary>
            <ul>{row.invoice_items.map((item, index) => <li key={index}>{item.description} · {item.quantity} × {item.unit_price} = {item.amount}</li>)}</ul>
            <p>Subtotal {row.subtotal} · Tax {row.tax_amount ?? '0'}</p>
          </details></td>
          <td>{row.clients.company_name}</td><td>{row.issue_date.slice(0, 10)}</td><td>{row.due_date.slice(0, 10)}</td>
          <td>{row.total_amount}</td><td>{row.status}
            {admin && row.status === 'DRAFT' && <button className="secondary-button" disabled={saving} onClick={() => save('patch', '/invoices/' + row.id + '/issue', {})}>Issue invoice</button>}
          </td>
        </tr>)}</tbody>
      </table></div>
      {data.invoices.length === 0 && <p className="directory-message">No invoices.</p>}
    </section>}
    {(payroll || invoices) && data && <footer className="directory-pagination">
        <span>Page {page}</span>
        <button className="secondary-button" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
        <button className="secondary-button" disabled={!data.hasMore} onClick={() => setPage(page + 1)}>Next</button>
    </footer>}
    {!payroll && !invoices && data && <div className="metric-grid">
      {data.attendance && <section className="panel dashboard-section">
        <h3>Attendance for {data.attendance.date}</h3>
        <dl><dt>Present</dt><dd>{data.attendance.present}</dd><dt>Late</dt><dd>{data.attendance.late}</dd><dt>Absent</dt><dd>{data.attendance.absent}</dd><dt>Pending verification</dt><dd>{data.attendance.pending_verification}</dd></dl>
      </section>}
      <section className="panel dashboard-section">
        <h3>Incident status</h3>
        <dl><dt>Open</dt><dd>{data.incidents.open}</dd><dt>Investigating</dt><dd>{data.incidents.investigating}</dd><dt>Resolved</dt><dd>{data.incidents.resolved}</dd></dl>
      </section>
    </div>}
  </main>
}
