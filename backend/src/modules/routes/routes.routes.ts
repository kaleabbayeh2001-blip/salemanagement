import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/auth.middleware';
import {
  getRoutes,
  getRouteById,
  createRoute,
  updateRoute,
  getTerritories,
  createTerritory,
  createAssignment,
  getAssignments,
  updateAssignment,
  deleteAssignment,
  getMyAssignments,
  getMyRoutes,
} from './routes.controller';

export const routesRouter = Router();
routesRouter.use(authenticate);

routesRouter.get('/territories', getTerritories);
routesRouter.post('/territories', authorize('GENERAL_MANAGER', 'SYSTEM_ADMIN'), createTerritory);

// My assignments (current week) — must be before /:id to avoid route conflict
routesRouter.get('/assignments/my', getMyAssignments);
routesRouter.get('/my', getMyRoutes);

routesRouter.get('/', getRoutes);
routesRouter.get('/:id', getRouteById);
// Only GM/Admin can create routes
routesRouter.post('/', authorize('GENERAL_MANAGER', 'SYSTEM_ADMIN'), createRoute);
// Only GM/Admin can update routes
routesRouter.put('/:id', authorize('GENERAL_MANAGER', 'SYSTEM_ADMIN'), updateRoute);

// Route assignments — GM/Admin only for mutations
routesRouter.get('/:id/assignments', getAssignments);
routesRouter.post('/:id/assignments', authorize('GENERAL_MANAGER', 'SYSTEM_ADMIN'), createAssignment);
routesRouter.patch('/assignments/:assignmentId', authorize('GENERAL_MANAGER', 'SYSTEM_ADMIN'), updateAssignment);
routesRouter.delete('/assignments/:assignmentId', authorize('GENERAL_MANAGER', 'SYSTEM_ADMIN'), deleteAssignment);
