import { createInvoice, getInvoice, getInvoiceSummary, listInvoicePayments, listInvoices, updateInvoice } from '../services/invoice.service.js';
import { parseInvoiceId, validateInvoiceCreate, validateInvoiceListQuery, validateInvoiceUpdate } from '../validators/invoice.validator.js';

export async function listInvoicesController(req, res) { res.json({ success: true, ...(await listInvoices(req.user, validateInvoiceListQuery(req.query))) }); }
export async function summaryInvoicesController(req, res) { res.json({ success: true, summary: await getInvoiceSummary(req.user) }); }
export async function getInvoiceController(req, res) { res.json({ success: true, invoice: await getInvoice(req.user, parseInvoiceId(req.params.invoiceId)) }); }
export async function createInvoiceController(req, res) { res.status(201).json({ success: true, invoice: await createInvoice({ actor: req.user, input: validateInvoiceCreate(req.body) }) }); }
export async function updateInvoiceController(req, res) { res.json({ success: true, invoice: await updateInvoice({ actor: req.user, invoiceId: parseInvoiceId(req.params.invoiceId), input: validateInvoiceUpdate(req.body) }) }); }
export async function myInvoicesController(req, res) { res.json({ success: true, ...(await listInvoices(req.user, validateInvoiceListQuery(req.query))) }); }
export async function myInvoiceController(req, res) { res.json({ success: true, invoice: await getInvoice(req.user, parseInvoiceId(req.params.invoiceId)) }); }
export async function invoicePaymentsController(req, res) { res.json({ success: true, ...(await listInvoicePayments(req.user, parseInvoiceId(req.params.invoiceId))) }); }
