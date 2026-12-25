import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middleware/auth.middleware';
import { AppError } from '../../middleware/errorHandler';
import * as attendanceService from './attendance.service';

export const getAttendance = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const callerRole = req.user!.role;

    if (callerRole === 'ACCOUNTANT' || callerRole === 'STOREKEEPER') {
      throw new AppError('Access denied', 403);
    }

    let date        = req.query.date      as string | undefined;
    const startDate = req.query.startDate as string | undefined;
    const endDate   = req.query.endDate   as string | undefined;
    let userId: string | undefined;
    let role: 'SALES_PERSON' | 'ORDER_BOOKER' | 'ALL';

    if (callerRole === 'GENERAL_MANAGER' || callerRole === 'SYSTEM_ADMIN') {
      userId = req.query.userId as string | undefined;
      const qRole = req.query.role as string | undefined;
      if (qRole === 'SALES_PERSON' || qRole === 'ORDER_BOOKER') {
        role = qRole;
      } else {
        role = 'ALL';
      }
    } else if (callerRole === 'SALES_PERSON') {
      userId = req.user!.id;
      role = 'SALES_PERSON';
    } else if (callerRole === 'ORDER_BOOKER') {
      userId = req.user!.id;
      role = 'ORDER_BOOKER';
    } else {
      throw new AppError('Access denied', 403);
    }

    // Multi-day range: when startDate + endDate are both provided return
    // AttendanceDayResult[] so the caller can iterate by date.
    // Single-day (legacy): date param or no params → return AttendanceRecord[].
    if (startDate && endDate) {
      const result = await attendanceService.getAttendanceRange({ startDate, endDate, userId, role });
      return res.json(result);
    }

    const result = await attendanceService.getAttendance({ date, userId, role });
    res.json(result);
  } catch (err) {
    next(err);
  }
};
