import { Router } from 'express';
import { authenticate } from '../../middleware/auth.middleware';
import { getAttendance } from './attendance.controller';

export const attendanceRouter = Router();

attendanceRouter.use(authenticate);
attendanceRouter.get('/', getAttendance);
