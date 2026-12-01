import { Router } from 'express';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';
import {
  approveSalaryController, createSalaryController, getSalaryController,
  listSalariesController, listSalaryPaymentsController, mySalaryController,
  recordSalaryPaymentController, updateSalaryController,
} from '../controllers/salary.controller.js';

const router = Router();
const admin = [authenticate, authorizeRoles('SUPER_ADMIN', 'ADMIN')];
const readers = [authenticate, authorizeRoles('SUPER_ADMIN', 'ADMIN', 'GUARD')];

router.get('/me', authenticate, authorizeRoles('GUARD'), mySalaryController);
router.get('/me/history', authenticate, authorizeRoles('GUARD'), mySalaryController);
router.get('/', ...readers, listSalariesController);
router.post('/', ...admin, createSalaryController);
router.get('/:salaryId/payments', ...readers, listSalaryPaymentsController);
router.post('/:salaryId/payments', ...admin, recordSalaryPaymentController);
router.post('/:salaryId/approve', ...admin, approveSalaryController);
router.get('/:salaryId', ...readers, getSalaryController);
router.patch('/:salaryId', ...admin, updateSalaryController);

export default router;
