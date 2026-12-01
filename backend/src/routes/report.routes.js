import { Router } from 'express';
import { reportController, reportExportController } from '../controllers/analytics.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';

const router = Router();
router.get('/:reportType/export', authenticate, reportExportController);
router.get('/:reportType', authenticate, reportController);
export default router;
