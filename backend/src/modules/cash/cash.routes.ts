import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/auth.middleware';
import { getCashRecords, createCashRecord, updateCashRecord, deleteCashRecord, reconcileCash, getCashSummary, getCashReceipt } from './cash.controller';

export const cashRouter = Router();
cashRouter.use(authenticate);

cashRouter.get('/', getCashRecords);
cashRouter.get('/summary', getCashSummary);
cashRouter.get('/:id/receipt', authorize('ACCOUNTANT', 'GENERAL_MANAGER', 'SYSTEM_ADMIN'), getCashReceipt);
cashRouter.post('/', authorize('SALES_PERSON', 'SYSTEM_ADMIN'), createCashRecord);
cashRouter.put('/:id', authorize('SALES_PERSON', 'SYSTEM_ADMIN'), updateCashRecord);
cashRouter.delete('/:id', authorize('SALES_PERSON', 'SYSTEM_ADMIN'), deleteCashRecord);
cashRouter.put('/:id/reconcile', authorize('ACCOUNTANT', 'GENERAL_MANAGER', 'SYSTEM_ADMIN'), reconcileCash);
