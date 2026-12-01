import {
  approveSalary, createSalary, generatePayroll, getPayrollSummary, getSalary,
  listSalaries, listSalaryPayments, recordSalaryPayment, updateSalary,
} from '../services/salary.service.js';
import {
  parseSalaryId, validatePayrollGenerate, validateSalaryCreate,
  validateSalaryListQuery, validateSalaryPayment, validateSalaryUpdate,
} from '../validators/salary.validator.js';

export async function listSalariesController(req, res) {
  res.json({ success: true, ...(await listSalaries(req.user, validateSalaryListQuery(req.query))) });
}
export async function getSalaryController(req, res) {
  const id = parseSalaryId(req.params.salaryId);
  res.json({ success: true, salary: await getSalary(req.user, id.toString()) });
}
export async function createSalaryController(req, res) {
  const salary = await createSalary({ actor: req.user, input: validateSalaryCreate(req.body) });
  res.status(201).json({ success: true, salary });
}
export async function updateSalaryController(req, res) {
  const salary = await updateSalary({ actor: req.user, salaryId: req.params.salaryId, input: validateSalaryUpdate(req.body) });
  res.json({ success: true, salary });
}
export async function approveSalaryController(req, res) {
  const salary = await approveSalary({ actor: req.user, salaryId: req.params.salaryId });
  res.json({ success: true, salary });
}
export async function listSalaryPaymentsController(req, res) {
  const result = await listSalaryPayments(req.user, req.params.salaryId);
  res.json({ success: true, ...result });
}
export async function recordSalaryPaymentController(req, res) {
  const salary = await recordSalaryPayment({ actor: req.user, salaryId: req.params.salaryId, input: validateSalaryPayment(req.body) });
  res.status(201).json({ success: true, salary });
}
export async function mySalaryController(req, res) {
  const result = await listSalaries(req.user, validateSalaryListQuery(req.query));
  res.json({ success: true, ...result });
}
export async function payrollSummaryController(req, res) {
  const filters = validateSalaryListQuery(req.query);
  res.json({ success: true, summary: await getPayrollSummary({ actor: req.user, month: filters.month }) });
}
export async function payrollListController(req, res) {
  const filters = validateSalaryListQuery(req.query);
  res.json({ success: true, ...(await listSalaries(req.user, filters)) });
}
export async function generatePayrollController(req, res) {
  const result = await generatePayroll({ actor: req.user, ...validatePayrollGenerate(req.body) });
  res.status(201).json({ success: true, payroll: result });
}

