import { HttpError } from '../utils/http-error.js';
import { parseAccountId } from './account.validator.js';

export function validateNotificationQuery(query = {}) {
  const allowed = new Set(['page', 'pageSize', 'read']);
  if (Object.keys(query).some((key) => !allowed.has(key))) throw new HttpError(400, 'Unsupported notification filter.');
  const page = query.page === undefined ? 1 : Number(query.page);
  const pageSize = query.pageSize === undefined ? 20 : Number(query.pageSize);
  if (!Number.isInteger(page) || page < 1 || page > 1_000_000) throw new HttpError(400, 'Page must be a positive integer.');
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 50) throw new HttpError(400, 'Page size must be between 1 and 50.');
  if (query.read !== undefined && !['true', 'false'].includes(query.read)) throw new HttpError(400, 'Read filter must be true or false.');
  return { page, pageSize, ...(query.read === undefined ? {} : { isRead: query.read === 'true' }) };
}

export function parseNotificationId(value) {
  const id = parseAccountId(value);
  if (!id) throw new HttpError(400, 'A valid notification ID is required.');
  return id;
}
