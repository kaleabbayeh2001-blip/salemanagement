import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/auth.middleware';
import {
  getDeliveries,
  getTodayDeliveries,
  getDeliveryById,
  assignDelivery,
  confirmDelivery,
  failDelivery,
  followUpDelivery,
  startFollowUp,
  completeFollowUp,
  getFailedDeliveries,
  checkDeliveryStock,
  getDeliveryPricing,
  updateDeliveryPricing,
  getDeliveryVanStock,
  swapDeliveryItem,
} from './deliveries.controller';

export const deliveriesRouter = Router();

deliveriesRouter.use(authenticate);

deliveriesRouter.get('/', getDeliveries);
deliveriesRouter.get('/today', getTodayDeliveries);
deliveriesRouter.get('/failed', getFailedDeliveries);
deliveriesRouter.get('/:id', getDeliveryById);

// Real-time stock check before confirming a delivery (SP + supervisory roles)
deliveriesRouter.get('/:id/stock-check', authorize('SALES_PERSON', 'STOREKEEPER', 'GENERAL_MANAGER', 'SYSTEM_ADMIN'), checkDeliveryStock);

// Pricing correction — preview + apply. Manager / Admin only.
deliveriesRouter.get('/:id/pricing', authorize('GENERAL_MANAGER', 'SYSTEM_ADMIN'), getDeliveryPricing);
deliveriesRouter.patch('/:id/pricing', authorize('GENERAL_MANAGER', 'SYSTEM_ADMIN'), updateDeliveryPricing);

// Van stock for a delivery (product selector for swap). Manager / Admin only.
deliveriesRouter.get('/:id/van-stock', authorize('GENERAL_MANAGER', 'SYSTEM_ADMIN'), getDeliveryVanStock);

// Swap wrong product on a delivered item. Manager / Admin only.
deliveriesRouter.patch('/:id/swap-item', authorize('GENERAL_MANAGER', 'SYSTEM_ADMIN'), swapDeliveryItem);

// Storekeeper or Manager assigns delivery to sales person
deliveriesRouter.post('/assign', authorize('STOREKEEPER', 'GENERAL_MANAGER', 'ACCOUNTANT', 'SYSTEM_ADMIN'), assignDelivery);

// Sales Person confirms or fails delivery
deliveriesRouter.put('/:id/confirm', authorize('SALES_PERSON', 'SYSTEM_ADMIN'), confirmDelivery);
deliveriesRouter.put('/:id/fail', authorize('SALES_PERSON', 'SYSTEM_ADMIN'), failDelivery);

// Order Booker follows up failed delivery
deliveriesRouter.put('/:id/follow-up', authorize('ORDER_BOOKER', 'GENERAL_MANAGER', 'SYSTEM_ADMIN'), followUpDelivery);
deliveriesRouter.put('/:id/follow-up/start', authorize('ORDER_BOOKER', 'GENERAL_MANAGER', 'SYSTEM_ADMIN'), startFollowUp);
deliveriesRouter.put('/:id/follow-up/complete', authorize('ORDER_BOOKER', 'GENERAL_MANAGER', 'SYSTEM_ADMIN'), completeFollowUp);
