import prisma from '../config/prisma.js';
import { HttpError } from '../utils/http-error.js';
import { parseNotificationId } from '../validators/notification.validator.js';

const ADMIN_ROLES = ['SUPER_ADMIN', 'ADMIN'];

function uniqueIds(ids) {
  return [...new Set(ids.filter((id) => id !== null && id !== undefined).map((id) => BigInt(id).toString()))].map(BigInt);
}

// All automated notices are written using the caller's transaction client. Real Prisma
// always exposes this delegate; the guard supports focused unit-test doubles.
export async function createUserNotifications(tx, userIds, { title, message }) {
  const ids = uniqueIds(userIds);
  if (!ids.length || typeof tx.notifications?.createMany !== 'function') return 0;
  const activeUsers = await tx.users.findMany({ where: { id: { in: ids }, is_active: true }, select: { id: true } });
  const recipients = uniqueIds(activeUsers.map((user) => user.id));
  if (!recipients.length) return 0;
  const result = await tx.notifications.createMany({ data: recipients.map((user_id) => ({ user_id, title, message })) });
  return result.count;
}

export async function notifyAdmins(tx, notice, excludedUserId) {
  if (typeof tx.users?.findMany !== 'function') return 0;
  const admins = await tx.users.findMany({
    where: { role: { in: ADMIN_ROLES }, is_active: true, ...(excludedUserId ? { id: { not: BigInt(excludedUserId) } } : {}) },
    select: { id: true },
  });
  return createUserNotifications(tx, admins.map((row) => row.id), notice);
}

export async function notifyGuard(tx, guardId, notice) {
  if (typeof tx.guards?.findUnique !== 'function') return 0;
  const guard = await tx.guards.findUnique({ where: { id: BigInt(guardId) }, select: { user_id: true } });
  return createUserNotifications(tx, guard ? [guard.user_id] : [], notice);
}

export async function notifyClient(tx, clientId, notice) {
  if (typeof tx.clients?.findUnique !== 'function') return 0;
  const client = await tx.clients.findUnique({ where: { id: BigInt(clientId) }, select: { user_id: true } });
  return createUserNotifications(tx, client ? [client.user_id] : [], notice);
}

export async function notifySiteTeam(tx, siteId, notice, { includeAdmins = true, excludedUserId } = {}) {
  if (typeof tx.sites?.findUnique !== 'function') return 0;
  const site = await tx.sites.findUnique({
    where: { id: BigInt(siteId) },
    select: { supervisor_id: true, clients: { select: { user_id: true } } },
  });
  if (!site) return 0;
  const recipients = [site.clients?.user_id];
  if (site.supervisor_id && typeof tx.supervisors?.findUnique === 'function') {
    const supervisor = await tx.supervisors.findUnique({ where: { id: site.supervisor_id }, select: { user_id: true } });
    if (supervisor) recipients.push(supervisor.user_id);
  }
  if (includeAdmins && typeof tx.users?.findMany === 'function') {
    const admins = await tx.users.findMany({ where: { role: { in: ADMIN_ROLES }, is_active: true }, select: { id: true } });
    recipients.push(...admins.map((row) => row.id));
  }
  return createUserNotifications(tx, recipients.filter((id) => id !== null && id !== undefined && (!excludedUserId || BigInt(id) !== BigInt(excludedUserId))), notice);
}

export async function notifyGuardSupervisors(tx, guardId, notice) {
  if (typeof tx.assignments?.findMany !== 'function') return 0;
  const assignments = await tx.assignments.findMany({
    where: { guard_id: BigInt(guardId), status: 'ACTIVE' },
    select: { sites: { select: { supervisor_id: true } } },
    take: 1000,
  });
  const supervisorIds = [...new Set(assignments.map((row) => row.sites?.supervisor_id).filter(Boolean).map(String))].map(BigInt);
  if (!supervisorIds.length || typeof tx.supervisors?.findMany !== 'function') return 0;
  const supervisors = await tx.supervisors.findMany({ where: { id: { in: supervisorIds }, status: 'ACTIVE' }, select: { user_id: true } });
  return createUserNotifications(tx, supervisors.map((row) => row.user_id), notice);
}

export async function notifyShiftGuards(tx, shiftId, notice) {
  if (typeof tx.assignments?.findMany !== 'function') return 0;
  const assignments = await tx.assignments.findMany({
    where: { shift_id: BigInt(shiftId), status: 'ACTIVE' },
    select: { guards: { select: { user_id: true } } },
    take: 1000,
  });
  return createUserNotifications(tx, assignments.map((row) => row.guards?.user_id), notice);
}

function serializeNotification(row) {
  return {
    id: row.id.toString(), title: row.title, message: row.message,
    is_read: row.is_read === true, created_at: row.created_at?.toISOString() ?? null,
  };
}

export async function listNotifications(actorId, filters, db = prisma) {
  const userId = BigInt(actorId);
  const where = { user_id: userId, ...(filters.isRead === undefined ? {} : filters.isRead
    ? { is_read: true }
    : { OR: [{ is_read: false }, { is_read: null }] }) };
  const [rows, total] = await Promise.all([
    db.notifications.findMany({ where, orderBy: [{ created_at: 'desc' }, { id: 'desc' }], skip: (filters.page - 1) * filters.pageSize, take: filters.pageSize, select: { id: true, title: true, message: true, is_read: true, created_at: true } }),
    db.notifications.count({ where }),
  ]);
  return { notifications: rows.map(serializeNotification), pagination: { page: filters.page, pageSize: filters.pageSize, total, totalPages: Math.ceil(total / filters.pageSize) } };
}

export async function countUnreadNotifications(actorId, db = prisma) {
  return db.notifications.count({ where: { user_id: BigInt(actorId), OR: [{ is_read: false }, { is_read: null }] } });
}

export async function markNotificationRead(actorId, value, db = prisma) {
  const id = parseNotificationId(value);
  const result = await db.notifications.updateMany({ where: { id, user_id: BigInt(actorId), OR: [{ is_read: false }, { is_read: null }] }, data: { is_read: true } });
  if (result.count === 0) {
    const owned = await db.notifications.findFirst({ where: { id, user_id: BigInt(actorId) }, select: { id: true } });
    if (!owned) throw new HttpError(404, 'Notification not found.');
  }
}

export async function markAllNotificationsRead(actorId, db = prisma) {
  const result = await db.notifications.updateMany({ where: { user_id: BigInt(actorId), OR: [{ is_read: false }, { is_read: null }] }, data: { is_read: true } });
  return result.count;
}
