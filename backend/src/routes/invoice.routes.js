import { Router } from 'express';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';
import { createInvoiceController, getInvoiceController, invoicePaymentsController, listInvoicesController, myInvoiceController, myInvoicesController, summaryInvoicesController, updateInvoiceController } from '../controllers/invoice.controller.js';
import { invoicePaymentsController as paymentHistoryController } from '../controllers/payment.controller.js';

const router = Router();
const auth = [authenticate, authorizeRoles('SUPER_ADMIN', 'ADMIN', 'CLIENT')];
const admin = [authenticate, authorizeRoles('SUPER_ADMIN', 'ADMIN')];
router.get('/me', authenticate, authorizeRoles('CLIENT'), myInvoicesController);
router.get('/me/:invoiceId', authenticate, authorizeRoles('CLIENT'), myInvoiceController);
router.get('/summary', ...auth, summaryInvoicesController);
router.get('/', ...auth, listInvoicesController);
router.post('/', ...admin, createInvoiceController);
router.get('/:invoiceId/payments', ...auth, paymentHistoryController);
router.get('/:invoiceId', ...auth, getInvoiceController);
router.patch('/:invoiceId', ...admin, updateInvoiceController);
export default router;
