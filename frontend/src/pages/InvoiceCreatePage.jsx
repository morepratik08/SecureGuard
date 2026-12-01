import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, Plus, Trash2 } from 'lucide-react'
import { getApiErrorMessage } from '../api/client.js'
import { createInvoice } from '../api/invoiceApi.js'

const today = new Date().toISOString().slice(0, 10)
export default function InvoiceCreatePage() {
  const navigate = useNavigate(); const [clientId, setClientId] = useState(''); const [number, setNumber] = useState(''); const [issueDate, setIssueDate] = useState(today); const [dueDate, setDueDate] = useState(today)
  const [items, setItems] = useState([{ description: '', quantity: '1', unit_price: '' }]); const [status, setStatus] = useState('DRAFT'); const [busy, setBusy] = useState(false); const [error, setError] = useState('')
  const patchItem = (index, key, value) => setItems((current) => current.map((row, i) => i === index ? { ...row, [key]: value } : row))
  async function submit(event) { event.preventDefault(); setBusy(true); setError('')
    try { const result = await createInvoice({ client_id: clientId, invoice_number: number, issue_date: issueDate, due_date: dueDate, status, items: items.map((item) => ({ ...item, quantity: Number(item.quantity) })) }); navigate(`/invoices/${result.invoice.id}`) }
    catch (err) { setError(getApiErrorMessage(err, 'Unable to create invoice.')) } finally { setBusy(false) }
  }
  return <main className="directory-page invoice-page"><header className="directory-heading"><div><p className="eyebrow">CLIENT BILLING</p><h2>Create invoice</h2><p>Amounts are calculated from line items. No tax or discount is added.</p></div><Link className="secondary-button" to="/invoices"><ArrowLeft size={16} /> Invoices</Link></header>
    <form className="panel invoice-form" onSubmit={submit}><div className="invoice-fields"><label>Client profile ID<input required inputMode="numeric" pattern="[0-9]+" value={clientId} onChange={(e) => setClientId(e.target.value)} /></label><label>Invoice number<input required maxLength="50" value={number} onChange={(e) => setNumber(e.target.value)} /></label><label>Issue date<input required type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} /></label><label>Due date<input required type="date" min={issueDate} value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></label><label>Status<select value={status} onChange={(e) => setStatus(e.target.value)}><option value="DRAFT">Draft</option><option value="ISSUED">Issued</option></select></label></div>
      <div className="invoice-line-items"><div className="directory-table-title"><h3>Line items</h3><button type="button" className="secondary-button" onClick={() => setItems((rows) => [...rows, { description: '', quantity: '1', unit_price: '' }])}><Plus size={15} /> Add item</button></div>{items.map((item, index) => <div className="invoice-item-fields" key={index}><label>Description<input required maxLength="255" value={item.description} onChange={(e) => patchItem(index, 'description', e.target.value)} /></label><label>Quantity<input required type="number" min="1" step="1" value={item.quantity} onChange={(e) => patchItem(index, 'quantity', e.target.value)} /></label><label>Unit price (INR)<input required type="number" min="0.01" step="0.01" value={item.unit_price} onChange={(e) => patchItem(index, 'unit_price', e.target.value)} /></label><button type="button" className="icon-button" aria-label="Remove line item" disabled={items.length === 1} onClick={() => setItems((rows) => rows.filter((_, i) => i !== index))}><Trash2 size={17} /></button></div>)}</div>
      {error && <div className="directory-alert" role="alert">{error}</div>}<footer className="invoice-form-actions"><button className="primary-button" disabled={busy}>{busy ? 'Creating…' : 'Create invoice'}</button></footer>
    </form></main>
}
