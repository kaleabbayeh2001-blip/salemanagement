import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/auth.middleware';
import {
  getKpiTargetsByRole,
  getActiveTargetForUser,
  getAllKpiTargets,
  getKpiPerformance,
  createKpiTarget,
  updateKpiTarget,
  deleteKpiTarget,
} from './kpi-targets.controller';

export const kpiTargetsRouter = Router();

kpiTargetsRouter.use(authenticate);

// Read endpoints — any authenticated user
kpiTargetsRouter.get('/by-role',           getKpiTargetsByRole);
kpiTargetsRouter.get('/performance',       getKpiPerformance);
kpiTargetsRouter.get('/for-user/:userId',  getActiveTargetForUser);
kpiTargetsRouter.get('/',                  getAllKpiTargets);

// Write endpoints — GM and Admin only
kpiTargetsRouter.post(  '/',    authorize('GENERAL_MANAGER', 'SYSTEM_ADMIN'), createKpiTarget);
kpiTargetsRouter.put(   '/:id', authorize('GENERAL_MANAGER', 'SYSTEM_ADMIN'), updateKpiTarget);
kpiTargetsRouter.delete('/:id', authorize('GENERAL_MANAGER', 'SYSTEM_ADMIN'), deleteKpiTarget);
