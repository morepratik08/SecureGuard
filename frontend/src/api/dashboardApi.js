import { apiClient } from './client.js'

const dashboardPaths = { SUPER_ADMIN: 'super-admin', ADMIN: 'admin', SUPERVISOR: 'supervisor', GUARD: 'guard', CLIENT: 'client' }
export async function getDashboard(role, params) {
  const path = dashboardPaths[role]
  if (!path) throw new Error('Dashboard is not available for this role.')
  return (await apiClient.get(`/dashboard/${path}`, { params })).data
}
export async function getReport(reportType, params) { return (await apiClient.get(`/reports/${reportType}`, { params })).data }
export async function downloadReport(reportType, params) {
  const response = await apiClient.get(`/reports/${reportType}/export`, { params, responseType: 'blob' })
  const disposition = response.headers['content-disposition'] || ''
  const filename = disposition.match(/filename="([^"]+)"/)?.[1] || `secureguard-${reportType}-report.csv`
  const url = URL.createObjectURL(response.data)
  const link = document.createElement('a'); link.href = url; link.download = filename; link.click(); URL.revokeObjectURL(url)
}
