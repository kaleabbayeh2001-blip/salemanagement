import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/auth.middleware';
import { getWarehouses, getWarehouseById, createWarehouse, updateWarehouse } from './warehouses.controller';

export const warehousesRouter = Router();
warehousesRouter.use(authenticate);

// All authenticated users may list active warehouses (needed for dropdowns in GIN, receiving forms, etc.)
warehousesRouter.get('/', getWarehouses);
warehousesRouter.get('/:id', authorize('SYSTEM_ADMIN', 'GENERAL_MANAGER'), getWarehouseById);
warehousesRouter.post('/', authorize('SYSTEM_ADMIN'), createWarehouse);
warehousesRouter.put('/:id', authorize('SYSTEM_ADMIN', 'GENERAL_MANAGER'), updateWarehouse);
