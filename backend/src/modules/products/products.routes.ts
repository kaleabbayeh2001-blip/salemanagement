import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/auth.middleware';
import {
  getProducts,
  getProductById,
  createProduct,
  updateProduct,
  updateSkuConfig,
  getPriceTiers,
  updatePriceTiers,
} from './products.controller';

export const productsRouter = Router();
productsRouter.use(authenticate);

productsRouter.get('/',    getProducts);
productsRouter.get('/:id', getProductById);
productsRouter.post('/',   authorize('SYSTEM_ADMIN', 'GENERAL_MANAGER'), createProduct);
productsRouter.put('/:id', authorize('SYSTEM_ADMIN', 'GENERAL_MANAGER'), updateProduct);
productsRouter.put('/:id/sku-config', authorize('SYSTEM_ADMIN', 'GENERAL_MANAGER', 'ACCOUNTANT'), updateSkuConfig);
productsRouter.get('/:id/prices',     authorize('SYSTEM_ADMIN', 'GENERAL_MANAGER', 'ACCOUNTANT'), getPriceTiers);
productsRouter.put('/:id/prices',     authorize('SYSTEM_ADMIN', 'GENERAL_MANAGER', 'ACCOUNTANT'), updatePriceTiers);
