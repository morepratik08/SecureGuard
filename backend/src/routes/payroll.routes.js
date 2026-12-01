import { Router } from 'express';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';
import { generatePayrollController, payrollListController, payrollSummaryController } from '../controllers/salary.controller.js';

const router = Router();
const admin = [authenticate, authorizeRoles('SUPER_ADMIN', 'ADMIN')];

router.post('/generate', ...admin, generatePayrollController);
router.get('/summary', ...admin, payrollSummaryController);
router.get('/', ...admin, payrollListController);

export default router;
