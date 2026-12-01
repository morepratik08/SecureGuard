import { apiClient } from './client.js'

export async function getNotifications(params = {}) {
  return (await apiClient.get('/notifications', { params })).data
}
export async function getUnreadNotificationCount() {
  return (await apiClient.get('/notifications/unread-count')).data
}
export async function markNotificationRead(id) {
  return (await apiClient.patch(`/notifications/${encodeURIComponent(id)}/read`)).data
}
export async function markAllNotificationsRead() {
  return (await apiClient.patch('/notifications/read-all')).data
}
