import { Router } from 'express';
import { dashboardController, reportController, reportExportController } from '../controllers/analytics.controller.js';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';

const router = Router();
router.get('/super-admin', authenticate, authorizeRoles('SUPER_ADMIN'), dashboardController);
router.get('/admin', authenticate, authorizeRoles('ADMIN'), dashboardController);
router.get('/supervisor', authenticate, authorizeRoles('SUPERVISOR'), dashboardController);
router.get('/guard', authenticate, authorizeRoles('GUARD'), dashboardController);
router.get('/client', authenticate, authorizeRoles('CLIENT'), dashboardController);
export default router;
