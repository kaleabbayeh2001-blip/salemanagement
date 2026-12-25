import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/auth.middleware';
import { getLandmarks, createLandmark } from './landmarks.controller';

export const landmarksRouter = Router();
landmarksRouter.use(authenticate);

// All authenticated roles can read landmarks (needed when filling the registration form)
landmarksRouter.get('/', getLandmarks);

// OB, SP, GM, SYSTEM_ADMIN can create new landmarks inline
landmarksRouter.post(
  '/',
  authorize('ORDER_BOOKER', 'SALES_PERSON', 'GENERAL_MANAGER', 'SYSTEM_ADMIN'),
  createLandmark
);
