import { apiClient } from './client.js'

export async function getInvoices(params) { return (await apiClient.get('/invoices', { params })).data }
export async function getInvoiceSummary() { return (await apiClient.get('/invoices/summary')).data }
export async function getInvoice(id) { return (await apiClient.get(`/invoices/${id}`)).data }
export async function createInvoice(input) { return (await apiClient.post('/invoices', input)).data }
export async function updateInvoice(id, input) { return (await apiClient.patch(`/invoices/${id}`, input)).data }
export async function getPayments() { return (await apiClient.get('/payments')).data }
export async function getInvoicePayments(id) { return (await apiClient.get(`/invoices/${id}/payments`)).data }
export async function createPaymentOrder(invoiceId) { return (await apiClient.post('/payments/create-order', { invoice_id: invoiceId })).data }
export async function verifyPayment(input) { return (await apiClient.post('/payments/verify', input)).data }
