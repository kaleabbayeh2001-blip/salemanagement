import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/auth.middleware';
import { getBrands, createBrand, updateBrand } from './brands.controller';

export const brandsRouter = Router();
brandsRouter.use(authenticate);

brandsRouter.get('/', getBrands);
brandsRouter.post('/', authorize('SYSTEM_ADMIN', 'GENERAL_MANAGER'), createBrand);
brandsRouter.put('/:id', authorize('SYSTEM_ADMIN', 'GENERAL_MANAGER'), updateBrand);
