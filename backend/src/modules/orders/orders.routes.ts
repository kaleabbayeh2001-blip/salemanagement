import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/auth.middleware';
import {
  getOrders,
  getOrderById,
  createOrder,
  updateOrderStatus,
  getOrderTimeline,
  getPreviousDayOrders,
  getMyOrders,
  assignSalesperson,
} from './orders.controller';

export const ordersRouter = Router();

ordersRouter.use(authenticate);

ordersRouter.get('/', getOrders);
ordersRouter.get('/my', getMyOrders);
ordersRouter.get('/previous-day', getPreviousDayOrders);
ordersRouter.get('/:id', getOrderById);
ordersRouter.get('/:id/timeline', getOrderTimeline);

// SP, OB and Admin can create orders
ordersRouter.post('/', authorize('ORDER_BOOKER', 'SALES_PERSON', 'SYSTEM_ADMIN', 'GENERAL_MANAGER'), createOrder);

// Status transitions controlled by role
ordersRouter.put('/:id/status', updateOrderStatus);

// Assign salesperson to an unassigned order — Manager and Admin only
ordersRouter.patch('/:id/assign', authorize('GENERAL_MANAGER', 'SYSTEM_ADMIN'), assignSalesperson);
