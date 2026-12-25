import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/auth.middleware';
import {
  getUsers, getUserById, createUser, updateUser, deactivateUser, resetPassword,
  getUserRouteAssignments, getUserWarehouses, addUserWarehouse, removeUserWarehouse,
} from './users.controller';

export const usersRouter = Router();
usersRouter.use(authenticate);

usersRouter.get('/', authorize('GENERAL_MANAGER', 'SYSTEM_ADMIN', 'ACCOUNTANT', 'ORDER_BOOKER', 'SALES_PERSON', 'STOREKEEPER'), getUsers);
usersRouter.get('/:id', authorize('GENERAL_MANAGER', 'SYSTEM_ADMIN'), getUserById);
usersRouter.get('/:id/route-assignments', authorize('GENERAL_MANAGER', 'SYSTEM_ADMIN'), getUserRouteAssignments);
usersRouter.get('/:id/warehouses', authorize('GENERAL_MANAGER', 'SYSTEM_ADMIN', 'STOREKEEPER'), getUserWarehouses);
usersRouter.post('/', authorize('SYSTEM_ADMIN'), createUser);
usersRouter.post('/:id/warehouses', authorize('SYSTEM_ADMIN', 'GENERAL_MANAGER'), addUserWarehouse);
usersRouter.put('/:id', authorize('SYSTEM_ADMIN'), updateUser);
usersRouter.put('/:id/deactivate', authorize('SYSTEM_ADMIN'), deactivateUser);
usersRouter.put('/:id/reset-password', authorize('SYSTEM_ADMIN'), resetPassword);
usersRouter.delete('/:id/warehouses/:warehouseId', authorize('SYSTEM_ADMIN', 'GENERAL_MANAGER'), removeUserWarehouse);
