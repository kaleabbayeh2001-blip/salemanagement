import { Response, NextFunction } from 'express';
import { prisma } from '../../config/database';
import { AppError } from '../../middleware/errorHandler';
import { AuthRequest } from '../../middleware/auth.middleware';

export const getTerritories = async (_req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const territories = await prisma.territory.findMany({
      include: { _count: { select: { routes: true } } },
      orderBy: { name: 'asc' },
    });
    res.json(territories);
  } catch (err) { next(err); }
};

export const createTerritory = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { name, region } = req.body;
    if (!name) throw new AppError('name is required', 400);
    const territory = await prisma.territory.create({ data: { name, region } });
    res.status(201).json(territory);
  } catch (err) { next(err); }
};

export const getRoutes = async (_req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const routes = await prisma.route.findMany({
      include: {
        territory: { select: { name: true } },
        _count: { select: { outlets: true, orders: true, routeAssignments: true } },
      },
      orderBy: { name: 'asc' },
    });
    res.json(routes);
  } catch (err) { next(err); }
};

export const getRouteById = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const route = await prisma.route.findUnique({
      where: { id: req.params.id },
      include: {
        territory: true,
        outlets: {
          include: { _count: { select: { orders: true } } },
          orderBy: { name: 'asc' },
        },
        routeAssignments: {
          include: {
            user: { select: { id: true, name: true, employeeCode: true, role: true } },
          },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    if (!route) throw new AppError('Route not found', 404);
    res.json(route);
  } catch (err) { next(err); }
};

export const createRoute = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { routeCode, name } = req.body;
    if (!routeCode || !name) throw new AppError('routeCode and name are required', 400);

    const route = await prisma.route.create({
      data: { routeCode, name },
      include: { territory: true },
    });

    res.status(201).json(route);
  } catch (err) { next(err); }
};

export const updateRoute = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const existing = await prisma.route.findUnique({ where: { id: req.params.id } });
    if (!existing) throw new AppError('Route not found', 404);

    const route = await prisma.route.update({
      where: { id: req.params.id },
      data: req.body,
      include: { territory: true },
    });
    res.json(route);
  } catch (err) { next(err); }
};

// ─────────────────────────────────────────────
// ROUTE ASSIGNMENTS
// ─────────────────────────────────────────────

const VALID_DAYS = ['SUN','MON','TUE','WED','THU','FRI','SAT'];

/** Create a new assignment for a route */
export const createAssignment = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: routeId } = req.params;
    const { userId, role, scheduleType = 'WEEKLY_RECURRING', daysOfWeek = [], date } = req.body;

    if (!userId || !role) throw new AppError('userId and role are required', 400);
    if (!['SALESPERSON', 'ORDER_BOOKER'].includes(role)) throw new AppError('Invalid role', 400);

    if (scheduleType === 'WEEKLY_RECURRING') {
      if (!daysOfWeek.length) throw new AppError('At least one day is required for weekly recurring', 400);
      const invalid = daysOfWeek.filter((d: string) => !VALID_DAYS.includes(d));
      if (invalid.length) throw new AppError(`Invalid days: ${invalid.join(', ')}`, 400);
    } else if (scheduleType === 'ONE_TIME') {
      if (!date) throw new AppError('date is required for one-time assignment', 400);
    } else {
      throw new AppError('scheduleType must be WEEKLY_RECURRING or ONE_TIME', 400);
    }

    const [route, user] = await Promise.all([
      prisma.route.findUnique({ where: { id: routeId } }),
      prisma.user.findUnique({ where: { id: userId } }),
    ]);
    if (!route) throw new AppError('Route not found', 404);
    if (!user)  throw new AppError('User not found', 404);

    const assignment = await prisma.routeAssignment.create({
      data: {
        routeId,
        userId,
        role,
        scheduleType,
        daysOfWeek: scheduleType === 'WEEKLY_RECURRING' ? daysOfWeek : [],
        date: scheduleType === 'ONE_TIME' ? new Date(date) : null,
      },
      include: {
        user: { select: { id: true, name: true, employeeCode: true, role: true } },
      },
    });

    res.status(201).json(assignment);
  } catch (err) { next(err); }
};

/** List all assignments for a route */
export const getAssignments = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id: routeId } = req.params;

    const assignments = await prisma.routeAssignment.findMany({
      where: { routeId },
      include: {
        user: { select: { id: true, name: true, employeeCode: true, role: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json(assignments);
  } catch (err) { next(err); }
};

/** Update an assignment */
export const updateAssignment = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { assignmentId } = req.params;
    const { daysOfWeek, date, isActive, scheduleType } = req.body;

    const existing = await prisma.routeAssignment.findUnique({ where: { id: assignmentId } });
    if (!existing) throw new AppError('Assignment not found', 404);

    const data: any = {};
    if (daysOfWeek !== undefined) data.daysOfWeek = daysOfWeek;
    if (date !== undefined) data.date = new Date(date);
    if (isActive !== undefined) data.isActive = isActive;
    if (scheduleType !== undefined) data.scheduleType = scheduleType;

    const assignment = await prisma.routeAssignment.update({
      where: { id: assignmentId },
      data,
      include: {
        user: { select: { id: true, name: true, employeeCode: true, role: true } },
      },
    });

    res.json(assignment);
  } catch (err) { next(err); }
};

/** Delete an assignment */
export const deleteAssignment = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { assignmentId } = req.params;

    const existing = await prisma.routeAssignment.findUnique({ where: { id: assignmentId } });
    if (!existing) throw new AppError('Assignment not found', 404);

    await prisma.routeAssignment.delete({ where: { id: assignmentId } });

    res.json({ message: 'Assignment deleted' });
  } catch (err) { next(err); }
};

/** Get the authenticated user's active assignments for the current week */
export const getMyAssignments = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const now = new Date();
    const todayDay = VALID_DAYS[now.getDay()]; // 'SUN','MON',...

    const assignments = await prisma.routeAssignment.findMany({
      where: {
        userId: req.user!.id,
        isActive: true,
        OR: [
          { scheduleType: 'WEEKLY_RECURRING', daysOfWeek: { has: todayDay } },
          { scheduleType: 'ONE_TIME', date: { gte: new Date(now.setHours(0,0,0,0)), lte: new Date(now.setHours(23,59,59,999)) } },
        ],
      },
      include: {
        route: { select: { id: true, name: true, routeCode: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json(assignments);
  } catch (err) { next(err); }
};

/** Get the authenticated user's assigned routes for today */
export const getMyRoutes = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const now = new Date();
    const todayDay = VALID_DAYS[now.getDay()];
    const startOfDay = new Date(now); startOfDay.setHours(0,0,0,0);
    const endOfDay   = new Date(now); endOfDay.setHours(23,59,59,999);

    const assignments = await prisma.routeAssignment.findMany({
      where: {
        userId: req.user!.id,
        isActive: true,
        OR: [
          { scheduleType: 'WEEKLY_RECURRING', daysOfWeek: { has: todayDay } },
          { scheduleType: 'ONE_TIME', date: { gte: startOfDay, lte: endOfDay } },
        ],
      },
      include: {
        route: {
          include: {
            territory: { select: { name: true } },
            _count: { select: { outlets: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    // De-duplicate routes
    const seen = new Set<string>();
    const routes = assignments
      .map(a => a.route)
      .filter(r => { if (seen.has(r.id)) return false; seen.add(r.id); return true; });

    res.json(routes);
  } catch (err) { next(err); }
};

