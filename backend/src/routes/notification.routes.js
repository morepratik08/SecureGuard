import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { listNotificationsController, markAllNotificationsReadController, markNotificationReadController, unreadCountController } from '../controllers/notification.controller.js';

const router = Router();
router.use(authenticate);
router.get('/unread-count', unreadCountController);
router.get('/', listNotificationsController);
router.patch('/read-all', markAllNotificationsReadController);
router.patch('/:notificationId/read', markNotificationReadController);
export default router;
