import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/auth.middleware';
import {
  getInventory, getInventorySummary, receiveGoods, issueGoods,
  approveGoodsIssue, getGoodsIssues, getGoodsIssueById, getGoodsReceipts,
  adjustStock, getStockAdjustments, getBinCard, getBatches, getOrdersForGIN,
  getSalespersonStock, getSalespersonStockById,
  getSalespersonStockGroupedByStorekeeper,
  getStockAlerts, resolveStockAlert,
  reconcileSalespersonStock,
  returnSalespersonStock,
  createStockReturn,
  getStockReturns,
  getStockReturnById,
  getStockReturnWarehouseSuggestions,
  confirmStockReturn,
  rejectStockReturn,
} from './inventory.controller';

export const inventoryRouter = Router();
inventoryRouter.use(authenticate);

// Warehouse inventory
inventoryRouter.get('/', getInventory);
inventoryRouter.get('/summary', getInventorySummary);
inventoryRouter.get('/bin-card/:productId', getBinCard);
inventoryRouter.get('/batches', getBatches);
inventoryRouter.get('/goods-receipts', getGoodsReceipts);
inventoryRouter.get('/goods-issues', getGoodsIssues);
inventoryRouter.get('/goods-issues/:id', getGoodsIssueById);
inventoryRouter.get('/orders-for-gin', authorize('STOREKEEPER', 'SYSTEM_ADMIN', 'GENERAL_MANAGER'), getOrdersForGIN);

inventoryRouter.post('/receive', authorize('STOREKEEPER', 'SYSTEM_ADMIN'), receiveGoods);
inventoryRouter.post('/issue', authorize('STOREKEEPER', 'SYSTEM_ADMIN'), issueGoods);
inventoryRouter.put('/goods-issues/:id/approve', authorize('STOREKEEPER', 'GENERAL_MANAGER', 'ACCOUNTANT', 'SYSTEM_ADMIN'), approveGoodsIssue);
inventoryRouter.post('/adjust', authorize('STOREKEEPER', 'GENERAL_MANAGER', 'SYSTEM_ADMIN'), adjustStock);
inventoryRouter.get('/adjustments', authorize('GENERAL_MANAGER', 'SYSTEM_ADMIN', 'STOREKEEPER'), getStockAdjustments);

// Salesperson / van stock — live monitoring
// SALES_PERSON sees own stock; STOREKEEPER, GM, SYSTEM_ADMIN see all.
// ACCOUNTANT is granted read-only access for the financial stock review.
inventoryRouter.get('/salesperson-stock', authorize('STOREKEEPER', 'GENERAL_MANAGER', 'SYSTEM_ADMIN', 'SALES_PERSON', 'ACCOUNTANT'), getSalespersonStock);
// Grouped by storekeeper — used by SP return page (SP only)
inventoryRouter.get('/salesperson-stock/grouped-by-storekeeper', authorize('SALES_PERSON'), getSalespersonStockGroupedByStorekeeper);
// Return MUST be declared before /:id and /reconcile to avoid Express matching the literal path as an id param
inventoryRouter.post('/salesperson-stock/return', authorize('STOREKEEPER', 'GENERAL_MANAGER', 'SYSTEM_ADMIN'), returnSalespersonStock);
// Reconciliation MUST be declared before /:id to avoid Express matching 'reconcile' as an id param
inventoryRouter.get('/salesperson-stock/:id/reconcile', authorize('STOREKEEPER', 'GENERAL_MANAGER', 'SYSTEM_ADMIN'), reconcileSalespersonStock);
inventoryRouter.get('/salesperson-stock/:id', authorize('STOREKEEPER', 'GENERAL_MANAGER', 'SYSTEM_ADMIN', 'SALES_PERSON', 'ACCOUNTANT'), getSalespersonStockById);

// Stock replenishment alerts
inventoryRouter.get('/stock-alerts', authorize('STOREKEEPER', 'GENERAL_MANAGER', 'SYSTEM_ADMIN', 'SALES_PERSON', 'ACCOUNTANT'), getStockAlerts);
inventoryRouter.put('/stock-alerts/:id/resolve', authorize('STOREKEEPER', 'GENERAL_MANAGER', 'SYSTEM_ADMIN'), resolveStockAlert);

// ── Stock Return (two-step: SP submits → Storekeeper confirms) ───────────────
// SP creates a return request; Storekeeper reviews and confirms or rejects.
// Routes declared before /:id to avoid Express matching literal paths as id params.
inventoryRouter.post('/stock-returns',                   authorize('SALES_PERSON'),                                              createStockReturn);
inventoryRouter.get('/stock-returns',                    authorize('SALES_PERSON', 'STOREKEEPER', 'GENERAL_MANAGER', 'SYSTEM_ADMIN'), getStockReturns);
inventoryRouter.get('/stock-returns/:id',                authorize('SALES_PERSON', 'STOREKEEPER', 'GENERAL_MANAGER', 'SYSTEM_ADMIN'), getStockReturnById);
// Per-item warehouse suggestions (GIN trace) for the confirm dialog
inventoryRouter.get('/stock-returns/:id/warehouse-suggestions', authorize('STOREKEEPER', 'GENERAL_MANAGER', 'SYSTEM_ADMIN'), getStockReturnWarehouseSuggestions);
inventoryRouter.put('/stock-returns/:id/confirm',        authorize('STOREKEEPER', 'GENERAL_MANAGER', 'SYSTEM_ADMIN'),            confirmStockReturn);
inventoryRouter.put('/stock-returns/:id/reject',         authorize('STOREKEEPER', 'GENERAL_MANAGER', 'SYSTEM_ADMIN'),            rejectStockReturn);
