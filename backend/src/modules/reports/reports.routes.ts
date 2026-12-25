import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/auth.middleware';
import {
  getGmDashboard,
  getDailySalesReport,
  getDeliveryReport,
  getKpiSalesperson,
  getKpiOrderBooker,
  getStockReport,
  getFailedDeliveryReport,
  getRoutePerformance,
  getSkuPerformance,
  getMonthlySales,
  getOutletActivityReport,
  getDailyReconciliation,
  getLiveSalespersonStatus,
  getSalespersonStockDashboard,
  getObVisitReport,
  getStorekeeperDailyReport,
  getAccountantDailyReport,
  getAdminDailyReport,
  getSpDailyReport,
} from './reports.controller';

export const reportsRouter = Router();

// All report endpoints require authentication
reportsRouter.use(authenticate);

// ── Management-only reports ─────────────────────────────────────────────────
// GM, Accountant, and System Admin can see all financial + operational reports.
const mgmt = authorize('GENERAL_MANAGER', 'SYSTEM_ADMIN', 'ACCOUNTANT');

// Storekeeper also needs access to operational/stock reports (not financial ones)
const storeReports = authorize('GENERAL_MANAGER', 'SYSTEM_ADMIN', 'ACCOUNTANT', 'STOREKEEPER');

reportsRouter.get('/gm-dashboard',        mgmt, getGmDashboard);
reportsRouter.get('/daily-sales',         mgmt, getDailySalesReport);
reportsRouter.get('/delivery',            storeReports, getDeliveryReport);
reportsRouter.get('/stock',               storeReports, getStockReport);
reportsRouter.get('/failed-deliveries',   storeReports, getFailedDeliveryReport);
reportsRouter.get('/route-performance',   mgmt, getRoutePerformance);
reportsRouter.get('/sku-performance',     mgmt, getSkuPerformance);
reportsRouter.get('/monthly-sales',       mgmt, getMonthlySales);
reportsRouter.get('/outlet-activity',     mgmt, getOutletActivityReport);
reportsRouter.get('/daily-reconciliation',mgmt, getDailyReconciliation);
reportsRouter.get('/live-sp-status',      storeReports, getLiveSalespersonStatus);
reportsRouter.get('/salesperson-stock',   storeReports, getSalespersonStockDashboard);

// ── Personal KPI reports ────────────────────────────────────────────────────
// Salespersons and order bookers can view their own KPIs.
// Management roles can also access these to review any employee's KPIs.
reportsRouter.get(
  '/kpi/salesperson',
  authorize('GENERAL_MANAGER', 'SYSTEM_ADMIN', 'ACCOUNTANT', 'SALES_PERSON'),
  getKpiSalesperson,
);
reportsRouter.get(
  '/kpi/order-booker',
  authorize('GENERAL_MANAGER', 'SYSTEM_ADMIN', 'ACCOUNTANT', 'ORDER_BOOKER'),
  getKpiOrderBooker,
);

reportsRouter.get('/ob-visit-report', authorize('ORDER_BOOKER', 'GENERAL_MANAGER', 'SYSTEM_ADMIN'), getObVisitReport);

// ── Daily print reports ─────────────────────────────────────────────────────
reportsRouter.get('/sp-daily',           authorize('STOREKEEPER', 'ACCOUNTANT', 'GENERAL_MANAGER', 'SYSTEM_ADMIN'), getSpDailyReport);
reportsRouter.get('/storekeeper-daily',  authorize('STOREKEEPER', 'GENERAL_MANAGER', 'SYSTEM_ADMIN'),               getStorekeeperDailyReport);
reportsRouter.get('/accountant-daily',   authorize('ACCOUNTANT',  'GENERAL_MANAGER', 'SYSTEM_ADMIN'),               getAccountantDailyReport);
reportsRouter.get('/admin-daily',        authorize('GENERAL_MANAGER', 'SYSTEM_ADMIN'),                              getAdminDailyReport);
