import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/auth.middleware';
import {
  getOutlets, getOutletById, createOutlet, updateOutlet,
  recordVisit, updateShelfItems, registerAndOrder, deleteOutlet,
  importOutlets, getOutletsExport,
} from './outlets.controller';

export const outletsRouter = Router();
outletsRouter.use(authenticate);

outletsRouter.get('/', getOutlets);
// Export must come BEFORE /:id so it isn't swallowed as a param
outletsRouter.get('/export', authorize('GENERAL_MANAGER', 'SYSTEM_ADMIN'), getOutletsExport);
outletsRouter.get('/:id', getOutletById);

// SP and OB can register outlets and take orders
outletsRouter.post('/', authorize('ORDER_BOOKER', 'SALES_PERSON', 'GENERAL_MANAGER', 'SYSTEM_ADMIN'), createOutlet);
// Full outlet edits restricted to admin and general manager only
outletsRouter.put('/:id', authorize('GENERAL_MANAGER', 'SYSTEM_ADMIN'), updateOutlet);
outletsRouter.post('/:id/visit', authorize('ORDER_BOOKER', 'SALES_PERSON'), recordVisit);
outletsRouter.put('/:id/shelf', authorize('ORDER_BOOKER', 'SALES_PERSON'), updateShelfItems);

// Register outlet + take order in one shot
outletsRouter.post('/register-and-order', authorize('ORDER_BOOKER', 'SALES_PERSON', 'GENERAL_MANAGER', 'SYSTEM_ADMIN'), registerAndOrder);

// Bulk import from Excel — admin/GM only
outletsRouter.post('/import', authorize('GENERAL_MANAGER', 'SYSTEM_ADMIN'), importOutlets);

// Delete outlet — restricted to admins and general manager only
outletsRouter.delete('/:id', authorize('GENERAL_MANAGER', 'SYSTEM_ADMIN'), deleteOutlet);
