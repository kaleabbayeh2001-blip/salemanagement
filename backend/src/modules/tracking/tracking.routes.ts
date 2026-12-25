import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/auth.middleware';
import {
  postLocation,
  getAgentPositions,
  getAgentTrail,
  getRouteMap,
} from './tracking.controller';

export const trackingRouter = Router();

trackingRouter.use(authenticate);

// Only sales persons and order bookers post their GPS position
trackingRouter.post('/location', authorize('SALES_PERSON', 'ORDER_BOOKER'), postLocation);

// Manager/admin sees all active agent pins on the map
trackingRouter.get('/agents', authorize('GENERAL_MANAGER', 'SYSTEM_ADMIN', 'STOREKEEPER', 'ACCOUNTANT'), getAgentPositions);

// Manager drills into one agent's path today
trackingRouter.get('/agents/:userId/trail', authorize('GENERAL_MANAGER', 'SYSTEM_ADMIN'), getAgentTrail);

// Any authenticated user can fetch the GPS outlet layout for a route
trackingRouter.get('/routes/:routeId', getRouteMap);
