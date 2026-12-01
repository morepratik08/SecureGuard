import { apiClient } from './client.js'

export async function getPayrollSummary(params = {}) {
  return (await apiClient.get('/payroll/summary', { params })).data.summary
}

export async function getPayroll(params = {}) {
  return (await apiClient.get('/payroll', { params })).data
}

export async function generatePayroll(month) {
  return (await apiClient.post('/payroll/generate', { month })).data.payroll
}

export async function getSalaries(params = {}) {
  return (await apiClient.get('/salaries', { params })).data
}

export async function getMySalaries(params = {}) {
  return (await apiClient.get('/salaries/me/history', { params })).data
}

export async function getSalary(salaryId) {
  return (await apiClient.get(`/salaries/${salaryId}`)).data.salary
}

export async function updateSalary(salaryId, payload) {
  return (await apiClient.patch(`/salaries/${salaryId}`, payload)).data.salary
}

export async function approveSalary(salaryId) {
  return (await apiClient.post(`/salaries/${salaryId}/approve`)).data.salary
}

export async function getSalaryPayments(salaryId) {
  return (await apiClient.get(`/salaries/${salaryId}/payments`)).data
}

export async function recordSalaryPayment(salaryId, payload) {
  return (await apiClient.post(`/salaries/${salaryId}/payments`, payload)).data.salary
}
