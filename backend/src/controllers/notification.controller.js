import { countUnreadNotifications, listNotifications, markAllNotificationsRead, markNotificationRead } from '../services/notification.service.js';
import { validateNotificationQuery } from '../validators/notification.validator.js';

export async function listNotificationsController(req, res) {
  res.json({ success: true, ...(await listNotifications(req.user.id, validateNotificationQuery(req.query))) });
}

export async function unreadCountController(req, res) {
  res.json({ success: true, unreadCount: await countUnreadNotifications(req.user.id) });
}

export async function markNotificationReadController(req, res) {
  await markNotificationRead(req.user.id, req.params.notificationId);
  res.json({ success: true });
}

export async function markAllNotificationsReadController(req, res) {
  const updated = await markAllNotificationsRead(req.user.id);
  res.json({ success: true, updated });
}
