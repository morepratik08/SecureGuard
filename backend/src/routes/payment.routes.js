import { Router } from 'express';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';
import { createPaymentOrderController, listPaymentsController, verifyPaymentController } from '../controllers/payment.controller.js';

const router = Router();
const clients = [authenticate, authorizeRoles('CLIENT')];
router.post('/create-order', ...clients, createPaymentOrderController);
router.post('/verify', ...clients, verifyPaymentController);
router.get('/', authenticate, authorizeRoles('SUPER_ADMIN', 'ADMIN', 'CLIENT'), listPaymentsController);
export default router;
