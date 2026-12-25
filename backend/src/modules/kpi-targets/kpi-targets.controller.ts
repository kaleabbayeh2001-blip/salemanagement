import { Response, NextFunction } from 'express';
import { prisma } from '../../config/database';
import { AuthRequest } from '../../middleware/auth.middleware';
import { UserRole } from '@prisma/client';

// ─── helpers ────────────────────────────────────────────────────────────────

// "Active" = the latest target whose effectiveFrom is on or before today.
// KPI targets are set per-day; a newer effective date supersedes older ones.
const activeWhere = (today: Date) => ({
  effectiveFrom: { lte: today },
});

// ─── GET /kpi-targets/by-role?role=SALES_PERSON
// Returns the currently active role-level default for a role.
export const getKpiTargetsByRole = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { role } = req.query;
    if (!role || !Object.values(UserRole).includes(role as UserRole)) {
      return res.status(400).json({ error: 'Invalid role provided' });
    }

    const today = new Date();
    const target = await prisma.kpiTarget.findFirst({
      where: { userRole: role as UserRole, userId: null, ...activeWhere(today) },
      orderBy: { effectiveFrom: 'desc' },
    });

    if (!target) {
      return res.status(404).json({ error: `No active KPI default found for role ${role}` });
    }

    res.json(target);
  } catch (err) {
    next(err);
  }
};

// ─── GET /kpi-targets/for-user/:userId
// Returns the currently active target for a specific user:
// personal target first, then role default.
export const getActiveTargetForUser = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { userId } = req.params;
    const today = new Date();

    // Find the user to know their role
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true } });
    if (!user) return res.status(404).json({ error: 'User not found' });

    // Personal target
    const personal = await prisma.kpiTarget.findFirst({
      where: { userId, ...activeWhere(today) },
      orderBy: { effectiveFrom: 'desc' },
    });

    if (personal) return res.json({ ...personal, source: 'personal' });

    // Role default fallback
    const roleDefault = await prisma.kpiTarget.findFirst({
      where: { userRole: user.role, userId: null, ...activeWhere(today) },
      orderBy: { effectiveFrom: 'desc' },
    });

    if (roleDefault) return res.json({ ...roleDefault, source: 'role_default' });

    return res.status(404).json({ error: 'No active KPI target found for this user' });
  } catch (err) {
    next(err);
  }
};

// ─── GET /kpi-targets
// All targets with optional filters: role, userId, type=personal|default
export const getAllKpiTargets = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { role, userId, type, skip = '0', take = '100' } = req.query;

    const where: any = {};
    if (role)   where.userRole = role as UserRole;
    if (userId) where.userId   = userId as string;
    if (type === 'personal') where.userId = { not: null };
    if (type === 'default')  where.userId = null;

    const [targets, total] = await Promise.all([
      prisma.kpiTarget.findMany({
        where,
        include: {
          createdByUser: { select: { id: true, name: true, email: true } },
          targetUser:    { select: { id: true, name: true, email: true, employeeCode: true, role: true } },
        },
        orderBy: [{ userRole: 'asc' }, { effectiveFrom: 'desc' }],
        skip: parseInt(skip as string),
        take: parseInt(take as string),
      }),
      prisma.kpiTarget.count({ where }),
    ]);

    res.json({ targets, pagination: { total, skip: parseInt(skip as string), take: parseInt(take as string) } });
  } catch (err) {
    next(err);
  }
};

// ─── GET /kpi-targets/performance
// Returns actual vs target for every SP and OB for a date range.
export const getKpiPerformance = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { startDate, endDate } = req.query;

    const start = startDate ? new Date(startDate as string) : (() => {
      const d = new Date(); d.setDate(d.getDate() - d.getDay()); d.setHours(0, 0, 0, 0); return d;
    })();
    const end = endDate ? new Date(endDate as string) : new Date();
    end.setHours(23, 59, 59, 999);

    const today = new Date();

    // All active SPs and OBs
    const people = await prisma.user.findMany({
      where: { role: { in: ['SALES_PERSON', 'ORDER_BOOKER'] }, isActive: true },
      select: { id: true, name: true, employeeCode: true, role: true },
      orderBy: [{ role: 'asc' }, { name: 'asc' }],
    });

    // All visit counts in range
    const visitCounts = await prisma.outletVisit.groupBy({
      by: ['userId'],
      where: { visitDate: { gte: start, lte: end } },
      _count: { _all: true },
    });
    const visitMap = new Map(visitCounts.map(v => [v.userId, v._count._all]));

    // Productive visit counts (visits where isProductive = true)
    const productiveCounts = await prisma.outletVisit.groupBy({
      by: ['userId'],
      where: { visitDate: { gte: start, lte: end }, isProductive: true },
      _count: { _all: true },
    });
    const productiveMap = new Map(productiveCounts.map(v => [v.userId, v._count._all]));

    // Order counts (submitted or beyond) per orderBookerId
    const obOrderCounts = await prisma.order.groupBy({
      by: ['orderBookerId'],
      where: {
        orderDate: { gte: start, lte: end },
        status: { notIn: ['DRAFT', 'CANCELLED'] },
      },
      _count: { _all: true },
      _sum: { totalBoxes: true },
    });
    const obOrderCountMap = new Map(obOrderCounts.map(o => [o.orderBookerId, o._count._all]));
    const obBoxMap        = new Map(obOrderCounts.map(o => [o.orderBookerId, o._sum.totalBoxes ?? 0]));

    // SP delivery counts (delivered)
    const spDeliveryCount = await prisma.delivery.groupBy({
      by: ['salespersonId'],
      where: {
        deliveredAt: { gte: start, lte: end },
        status: 'DELIVERED',
        salespersonId: { not: null },
      },
      _count: { _all: true },
    });
    const spDeliveryMap = new Map(
      spDeliveryCount.map(d => [d.salespersonId as string, d._count._all])
    );

    // Fetch targets for all people (personal first, then role default)
    const allTargets = await prisma.kpiTarget.findMany({
      where: {
        OR: [
          { userId: { in: people.map(p => p.id) }, ...activeWhere(today) },
          { userId: null, userRole: { in: ['SALES_PERSON', 'ORDER_BOOKER'] }, ...activeWhere(today) },
        ],
      },
      orderBy: { effectiveFrom: 'desc' },
    });

    // Build target map: personal wins over role default
    const personalTargetMap  = new Map<string, typeof allTargets[0]>();
    const roleDefaultMap = new Map<UserRole, typeof allTargets[0]>();

    for (const t of allTargets) {
      if (t.userId) {
        if (!personalTargetMap.has(t.userId)) personalTargetMap.set(t.userId, t);
      } else {
        if (!roleDefaultMap.has(t.userRole)) roleDefaultMap.set(t.userRole, t);
      }
    }

    const rows = people.map(person => {
      const target = personalTargetMap.get(person.id) ?? roleDefaultMap.get(person.role as UserRole) ?? null;
      const visits      = visitMap.get(person.id) ?? 0;
      const productive  = productiveMap.get(person.id) ?? 0;
      const orders      = obOrderCountMap.get(person.id) ?? 0;
      const deliveries  = spDeliveryMap.get(person.id) ?? 0;
      const boxes       = obBoxMap.get(person.id) ?? 0;
      const avgOrder    = orders > 0 ? boxes / orders : 0;

      return {
        person,
        target: target
          ? {
              id: target.id,
              visitTarget:      target.visitTarget,
              productiveTarget: target.productiveTarget,
              avgOrderTarget:   target.avgOrderTarget,
              source: target.userId ? 'personal' : 'role_default',
            }
          : null,
        actual: {
          visits,
          productive,
          orders,
          deliveries,
          avgOrder: Math.round(avgOrder * 10) / 10,
        },
        pct: target
          ? {
              visits:      target.visitTarget      > 0 ? Math.round((visits      / target.visitTarget)      * 100) : null,
              productive:  target.productiveTarget  > 0 ? Math.round((productive  / target.productiveTarget)  * 100) : null,
              avgOrder:    target.avgOrderTarget    > 0 ? Math.round((avgOrder    / target.avgOrderTarget)    * 100) : null,
            }
          : null,
      };
    });

    res.json({ rows, period: { start: start.toISOString(), end: end.toISOString() } });
  } catch (err) {
    next(err);
  }
};

// ─── POST /kpi-targets
export const createKpiTarget = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { userRole, userId, visitTarget, productiveTarget, avgOrderTarget, effectiveFrom } = req.body;

    if (!userRole || visitTarget === undefined || productiveTarget === undefined || avgOrderTarget === undefined) {
      return res.status(400).json({ error: 'Missing required fields: userRole, visitTarget, productiveTarget, avgOrderTarget' });
    }
    if (!Object.values(UserRole).includes(userRole)) {
      return res.status(400).json({ error: 'Invalid userRole' });
    }
    if (visitTarget < 0 || productiveTarget < 0 || avgOrderTarget < 0) {
      return res.status(400).json({ error: 'Targets must be non-negative numbers' });
    }

    // If userId provided, verify the user exists and their role matches
    if (userId) {
      const targetUser = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
      if (!targetUser) return res.status(404).json({ error: 'Target user not found' });
      if (targetUser.role !== userRole) {
        return res.status(400).json({ error: `User role (${targetUser.role}) does not match provided userRole (${userRole})` });
      }
    }

    const effectiveDate = effectiveFrom ? new Date(effectiveFrom) : new Date();

    // One target per effective date per person/role
    const conflictWhere: any = {
      userRole,
      effectiveFrom: effectiveDate,
    };
    if (userId) {
      conflictWhere.userId = userId;
    } else {
      conflictWhere.userId = null;
    }

    const existing = await prisma.kpiTarget.findFirst({ where: conflictWhere });
    if (existing) {
      const label = userId ? 'for this person' : `for role ${userRole}`;
      return res.status(409).json({
        error: `A KPI target already exists ${label} on this date. Edit that target instead.`,
      });
    }

    const target = await prisma.kpiTarget.create({
      data: {
        userRole,
        userId:          userId ?? null,
        visitTarget,
        productiveTarget,
        avgOrderTarget,
        effectiveFrom:   effectiveDate,
        createdBy:       req.user!.id,
      },
      include: {
        createdByUser: { select: { id: true, name: true, email: true } },
        targetUser:    { select: { id: true, name: true, email: true, employeeCode: true } },
      },
    });

    res.status(201).json({ message: 'KPI target created', target });
  } catch (err) {
    next(err);
  }
};

// ─── PUT /kpi-targets/:id
export const updateKpiTarget = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const { visitTarget, productiveTarget, avgOrderTarget } = req.body;

    const target = await prisma.kpiTarget.findUnique({ where: { id } });
    if (!target) return res.status(404).json({ error: 'KPI target not found' });

    if (visitTarget      !== undefined && visitTarget      < 0) return res.status(400).json({ error: 'visitTarget must be non-negative' });
    if (productiveTarget !== undefined && productiveTarget < 0) return res.status(400).json({ error: 'productiveTarget must be non-negative' });
    if (avgOrderTarget   !== undefined && avgOrderTarget   < 0) return res.status(400).json({ error: 'avgOrderTarget must be non-negative' });

    const updated = await prisma.kpiTarget.update({
      where: { id },
      data: {
        visitTarget:      visitTarget      !== undefined ? visitTarget      : target.visitTarget,
        productiveTarget: productiveTarget !== undefined ? productiveTarget : target.productiveTarget,
        avgOrderTarget:   avgOrderTarget   !== undefined ? avgOrderTarget   : target.avgOrderTarget,
        updatedAt: new Date(),
      },
      include: {
        createdByUser: { select: { id: true, name: true, email: true } },
        targetUser:    { select: { id: true, name: true, email: true, employeeCode: true } },
      },
    });

    res.json({ message: 'KPI target updated', target: updated });
  } catch (err) {
    next(err);
  }
};

// ─── DELETE /kpi-targets/:id  (hard delete)
export const deleteKpiTarget = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const target = await prisma.kpiTarget.findUnique({ where: { id } });
    if (!target) return res.status(404).json({ error: 'KPI target not found' });

    const deleted = await prisma.kpiTarget.delete({ where: { id } });

    res.json({ message: 'KPI target deleted', target: deleted });
  } catch (err) {
    next(err);
  }
};
