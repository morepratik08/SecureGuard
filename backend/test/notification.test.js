import assert from 'node:assert/strict';
import test from 'node:test';
import { validateNotificationQuery, parseNotificationId } from '../src/validators/notification.validator.js';
import { countUnreadNotifications, createUserNotifications, listNotifications, markAllNotificationsRead, markNotificationRead, notifySiteTeam } from '../src/services/notification.service.js';

test('notification query validation bounds pagination and read filters', () => {
  assert.deepEqual(validateNotificationQuery({ page: '2', pageSize: '10', read: 'false' }), { page: 2, pageSize: 10, isRead: false });
  assert.throws(() => validateNotificationQuery({ pageSize: '51' }), { statusCode: 400 });
  assert.throws(() => validateNotificationQuery({ read: '0' }), { statusCode: 400 });
  assert.throws(() => validateNotificationQuery({ recipientId: '1' }), { statusCode: 400 });
  assert.throws(() => parseNotificationId('nope'), { statusCode: 400 });
});

test('notification listing is owner-scoped and returns safe paginated fields', async () => {
  let query;
  const db = { notifications: {
    findMany: async (args) => { query = args; return [{ id: 12n, title: 'Shift changed', message: 'Your shift changed.', is_read: false, created_at: new Date('2026-01-01T00:00:00Z'), user_id: 88n }]; },
    count: async ({ where }) => { assert.equal(where.user_id, 88n); return 1; },
  } };
  const result = await listNotifications('88', { page: 1, pageSize: 10, isRead: false }, db);
  assert.equal(query.where.user_id, 88n); assert.deepEqual(query.where.OR, [{ is_read: false }, { is_read: null }]);
  assert.equal(result.notifications[0].id, '12'); assert.equal(result.notifications[0].user_id, undefined);
  assert.equal(result.pagination.total, 1);
});

test('unread count and read-all updates remain scoped to the authenticated user', async () => {
  let countWhere; let updateWhere;
  const db = { notifications: {
    count: async ({ where }) => { countWhere = where; return 3; },
    updateMany: async ({ where }) => { updateWhere = where; return { count: 3 }; },
  } };
  assert.equal(await countUnreadNotifications('4', db), 3);
  assert.deepEqual(countWhere, { user_id: 4n, OR: [{ is_read: false }, { is_read: null }] });
  assert.equal(await markAllNotificationsRead('4', db), 3);
  assert.deepEqual(updateWhere, { user_id: 4n, OR: [{ is_read: false }, { is_read: null }] });
});

test('mark read cannot update or disclose another user notification', async () => {
  let updateWhere;
  const db = { notifications: {
    updateMany: async ({ where }) => { updateWhere = where; return { count: 0 }; },
    findFirst: async ({ where }) => where.user_id === 2n ? { id: 7n } : null,
  } };
  await assert.rejects(markNotificationRead('1', '7', db), { statusCode: 404 });
  assert.deepEqual(updateWhere, { id: 7n, user_id: 1n, OR: [{ is_read: false }, { is_read: null }] });
  await markNotificationRead('2', '7', db);
});

test('automated notice creation de-duplicates recipients and filters inactive users', async () => {
  let inserted;
  const tx = {
    users: { findMany: async ({ where }) => { assert.equal(where.is_active, true); assert.deepEqual(where.id.in, [9n]); return [{ id: 9n }]; } },
    notifications: { createMany: async ({ data }) => { inserted = data; return { count: data.length }; } },
  };
  const count = await createUserNotifications(tx, [9n, 9n, null], { title: 'Notice', message: 'A scoped notice.' });
  assert.equal(count, 1); assert.deepEqual(inserted, [{ user_id: 9n, title: 'Notice', message: 'A scoped notice.' }]);
});

test('site notices resolve recipients from the site client, assigned supervisor, and active admins', async () => {
  let inserted;
  const tx = {
    sites: { findUnique: async () => ({ supervisor_id: 20n, clients: { user_id: 30n } }) },
    supervisors: { findUnique: async () => ({ user_id: 20n }) },
    users: { findMany: async ({ where }) => where.role
      ? [{ id: 1n }, { id: 2n }]
      : where.id.in.map((id) => ({ id })) },
    notifications: { createMany: async ({ data }) => { inserted = data; return { count: data.length }; } },
  };
  await notifySiteTeam(tx, 40n, { title: 'Incident reported', message: 'A scoped event.' }, { excludedUserId: 1n });
  assert.deepEqual(inserted.map((item) => item.user_id), [30n, 20n, 2n]);
});
