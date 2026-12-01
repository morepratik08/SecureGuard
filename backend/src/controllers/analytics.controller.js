import { exportReport, getDashboard, listReport } from '../services/analytics.service.js';
import { validateAnalyticsRange, validateReportFilters } from '../validators/analytics.validator.js';

export async function dashboardController(req, res) {
  const result = await getDashboard(req.user, validateAnalyticsRange(req.query));
  res.json({ success: true, ...result });
}
export async function reportController(req, res) {
  const filters = validateReportFilters(req.params.reportType, req.query);
  res.json({ success: true, ...(await listReport(req.user, req.params.reportType, filters)) });
}
export async function reportExportController(req, res) {
  const filters = validateReportFilters(req.params.reportType, req.query, { exportMode: true });
  const result = await exportReport(req.user, req.params.reportType, filters);
  res.status(200).set({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${result.filename}"`,
    'Cache-Control': 'no-store',
  }).send(result.csv);
}
