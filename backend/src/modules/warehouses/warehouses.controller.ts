import { Response, NextFunction } from 'express';
import { prisma } from '../../config/database';
import { AppError } from '../../middleware/errorHandler';
import { AuthRequest } from '../../middleware/auth.middleware';
import { createAuditLog } from '../../utils/auditHelper';

// ── List warehouses ───────────────────────────────────────────────────────────
export const getWarehouses = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { isActive } = req.query;
    const where: any = {};
    if (isActive !== undefined) where.isActive = isActive === 'true';

    const warehouses = await prisma.warehouse.findMany({
      where,
      include: {
        userAssignments: {
          where: { user: { isActive: true, role: 'STOREKEEPER' } },
          orderBy: [{ isPrimary: 'desc' }, { assignedAt: 'asc' }],
          select: { isPrimary: true, user: { select: { id: true, name: true, employeeCode: true } } },
        },
      },
      orderBy: { code: 'asc' },
    });

    // Flatten join-table assignments into the same `storekeepers` shape the
    // frontend already consumes, so secondary (non-primary) assignments show too.
    const result = warehouses.map(({ userAssignments, ...wh }) => ({
      ...wh,
      storekeepers: userAssignments.map(a => a.user),
      _count: { storekeepers: userAssignments.length },
    }));

    res.json(result);
  } catch (err) { next(err); }
};

// ── Single warehouse ──────────────────────────────────────────────────────────
export const getWarehouseById = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const warehouse = await prisma.warehouse.findUnique({
      where: { id: req.params.id },
      include: {
        userAssignments: {
          where: { user: { role: 'STOREKEEPER' } },
          orderBy: [{ isPrimary: 'desc' }, { assignedAt: 'asc' }],
          select: { isPrimary: true, user: { select: { id: true, name: true, employeeCode: true, isActive: true } } },
        },
        storekeepers: {
          select: { id: true, name: true, employeeCode: true, isActive: true },
        },
      },
    });
    if (!warehouse) throw new AppError('Warehouse not found', 404);
    const { userAssignments, ...rest } = warehouse;
    res.json({
      ...rest,
      storekeepers: userAssignments.filter(a => a.user.isActive).map(a => a.user),
    });
  } catch (err) { next(err); }
};

// ── Create warehouse ──────────────────────────────────────────────────────────
export const createWarehouse = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { code, name, location } = req.body;
    if (!code || !name) throw new AppError('code and name are required', 400);

    const existing = await prisma.warehouse.findUnique({ where: { code } });
    if (existing) throw new AppError(`Warehouse code "${code}" is already in use`, 409);

    const warehouse = await prisma.warehouse.create({
      data: { code: code.toUpperCase().trim(), name: name.trim(), location: location?.trim() ?? null },
    });

    await createAuditLog({
      entityType: 'Warehouse',
      entityId: warehouse.id,
      action: 'CREATE',
      newValues: { code, name, location },
      userId: req.user!.id,
    });

    res.status(201).json(warehouse);
  } catch (err) { next(err); }
};

// ── Update warehouse ──────────────────────────────────────────────────────────
export const updateWarehouse = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { name, location, isActive } = req.body;
    const warehouse = await prisma.warehouse.findUnique({ where: { id: req.params.id } });
    if (!warehouse) throw new AppError('Warehouse not found', 404);

    // If deactivating, make sure no active storekeeper is still assigned
    if (isActive === false) {
      const assignedCount = await prisma.userWarehouse.count({
        where: { warehouseId: req.params.id, user: { isActive: true, role: 'STOREKEEPER' } },
      });
      if (assignedCount > 0) {
        throw new AppError(
          `Cannot deactivate: ${assignedCount} active storekeeper(s) are still assigned to this warehouse. Reassign them first.`,
          400
        );
      }
    }

    const updated = await prisma.warehouse.update({
      where: { id: req.params.id },
      data: {
        ...(name     !== undefined && { name: name.trim() }),
        ...(location !== undefined && { location: location?.trim() ?? null }),
        ...(isActive !== undefined && { isActive }),
      },
    });

    await createAuditLog({
      entityType: 'Warehouse',
      entityId: req.params.id,
      action: 'UPDATE',
      oldValues: { name: warehouse.name, isActive: warehouse.isActive },
      newValues: { name, isActive },
      userId: req.user!.id,
    });

    res.json(updated);
  } catch (err) { next(err); }
};
