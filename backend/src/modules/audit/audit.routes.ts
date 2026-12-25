import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/auth.middleware';
import { getAuditLogs } from './audit.controller';

export const auditRouter = Router();
auditRouter.use(authenticate);
auditRouter.get('/', authorize('GENERAL_MANAGER', 'ACCOUNTANT', 'SYSTEM_ADMIN'), getAuditLogs);
