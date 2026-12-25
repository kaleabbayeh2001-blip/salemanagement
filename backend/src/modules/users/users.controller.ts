import { Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import { UserRole } from '@prisma/client';
import { prisma } from '../../config/database';
import { AppError } from '../../middleware/errorHandler';
import { AuthRequest } from '../../middleware/auth.middleware';
import { createAuditLog } from '../../utils/auditHelper';

// ─── Hardcoded System Admin — must never be modified or deactivated ───────────
const PROTECTED_ADMIN_EMAIL = 'admin@stika.com';

export const getUsers = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { role, isActive, search, routeId } = req.query;
    const where: any = {};

    // ORDER_BOOKER, SALES_PERSON, and STOREKEEPER can only look up SALES_PERSON users (for dropdown selection)
    const isLimitedRole = req.user!.role === 'ORDER_BOOKER' || req.user!.role === 'SALES_PERSON' || req.user!.role === 'STOREKEEPER';
    if (isLimitedRole) {
      where.role = 'SALES_PERSON';
      where.isActive = true;
    } else {
      if (role) where.role = role;
      if (isActive !== undefined) where.isActive = isActive === 'true';
    }

    if (routeId) where.routeId = routeId;
    if (search) {
      where.OR = [
        { name: { contains: search as string, mode: 'insensitive' } },
        { email: { contains: search as string, mode: 'insensitive' } },
        { employeeCode: { contains: search as string, mode: 'insensitive' } },
      ];
    }

    const users = await prisma.user.findMany({
      where,
      select: {
        id: true, employeeCode: true, name: true, email: true,
        phone: true, role: true, isActive: true, routeId: true,
        route: { select: { name: true } },
        warehouseId: true,
        warehouse: { select: { id: true, name: true, code: true } },
        warehouseAssignments: {
          select: {
            id: true, isPrimary: true,
            warehouse: { select: { id: true, name: true, code: true } },
          },
        },
        createdAt: true,
      },
      orderBy: { name: 'asc' },
    });

    res.json(users);
  } catch (err) {
    next(err);
  }
};

export const getUserById = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.params.id },
      select: {
        id: true, employeeCode: true, name: true, email: true,
        phone: true, role: true, isActive: true, routeId: true,
        route: { select: { id: true, name: true } },
        warehouseId: true,
        warehouse: { select: { id: true, name: true, code: true } },
        warehouseAssignments: {
          select: {
            id: true, isPrimary: true,
            warehouse: { select: { id: true, name: true, code: true } },
          },
        },
        createdAt: true, updatedAt: true,
      },
    });
    if (!user) throw new AppError('User not found', 404);
    res.json(user);
  } catch (err) {
    next(err);
  }
};

export const createUser = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { employeeCode, name, email, phone, role, routeId, warehouseId, warehouseIds, password } = req.body;
    if (!employeeCode || !name || !email || !role || !password) {
      throw new AppError('employeeCode, name, email, role, and password are required', 400);
    }

    // Normalize warehouse input: warehouseIds[] takes priority; fall back to single warehouseId
    const rawWarehouseIds: string[] = Array.isArray(warehouseIds) && warehouseIds.length > 0
      ? warehouseIds
      : warehouseId ? [warehouseId] : [];

    if (role === 'STOREKEEPER') {
      if (rawWarehouseIds.length === 0) throw new AppError('At least one warehouse assignment is required for storekeepers', 400);
      for (const wid of rawWarehouseIds) {
        const wh = await prisma.warehouse.findUnique({ where: { id: wid } });
        if (!wh || !wh.isActive) throw new AppError(`Warehouse ${wid} does not exist or is inactive`, 400);
      }
    }

    const primaryWarehouseId = role === 'STOREKEEPER' ? rawWarehouseIds[0] : null;

    const hashedPassword = await bcrypt.hash(password, 12);
    // Create the user and its warehouse assignments atomically — a failure
    // in either write rolls back both, so a storekeeper can never be left
    // with a warehouseId but zero UserWarehouse rows.
    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          employeeCode,
          name,
          email: email.toLowerCase(),
          phone,
          role: role as UserRole,
          routeId,
          warehouseId: primaryWarehouseId,
          passwordHash: hashedPassword,
        },
        select: {
          id: true, employeeCode: true, name: true, email: true,
          phone: true, role: true, isActive: true,
          warehouseId: true,
          warehouse: { select: { id: true, name: true, code: true } },
        },
      });

      // Create UserWarehouse junction rows for storekeepers (same transaction)
      if (role === 'STOREKEEPER' && rawWarehouseIds.length > 0) {
        await tx.userWarehouse.createMany({
          data: rawWarehouseIds.map((wid, idx) => ({
            userId: created.id,
            warehouseId: wid,
            isPrimary: idx === 0,
          })),
          skipDuplicates: true,
        });
      }

      return created;
    });

    await createAuditLog({
      entityType: 'User',
      entityId: user.id,
      action: 'CREATE',
      newValues: { employeeCode, name, email, role, warehouseIds: rawWarehouseIds },
      userId: req.user!.id,
    });

    res.status(201).json(user);
  } catch (err) {
    next(err);
  }
};

export const updateUser = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { name, phone, role, routeId, warehouseId, warehouseIds, isActive } = req.body;
    const user = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!user) throw new AppError('User not found', 404);

    if (user.email === PROTECTED_ADMIN_EMAIL) {
      throw new AppError('The System Admin account cannot be modified.', 403);
    }

    const effectiveRole = role ?? user.role;

    // Normalize warehouse input
    const rawWarehouseIds: string[] = Array.isArray(warehouseIds) && warehouseIds.length > 0
      ? warehouseIds
      : warehouseId ? [warehouseId] : [];

    if (effectiveRole === 'STOREKEEPER') {
      const effectiveWarehouseIds = rawWarehouseIds.length > 0
        ? rawWarehouseIds
        : (await prisma.userWarehouse.findMany({ where: { userId: req.params.id }, select: { warehouseId: true } })).map(r => r.warehouseId);

      if (effectiveWarehouseIds.length === 0) throw new AppError('At least one warehouse assignment is required for storekeepers', 400);
      for (const wid of effectiveWarehouseIds) {
        const wh = await prisma.warehouse.findUnique({ where: { id: wid } });
        if (!wh || !wh.isActive) throw new AppError(`Warehouse ${wid} does not exist or is inactive`, 400);
      }
    }

    const resolvedPrimaryWarehouseId = effectiveRole === 'STOREKEEPER'
      ? (rawWarehouseIds[0] ?? user.warehouseId)
      : null;

    // Update the user and swap its warehouse assignments atomically — the
    // old rows are only deleted if the new ones insert successfully, so the
    // storekeeper can never be left with zero assignments.
    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.user.update({
        where: { id: req.params.id },
        data: { name, phone, role, routeId, warehouseId: resolvedPrimaryWarehouseId, isActive },
        select: {
          id: true, employeeCode: true, name: true, email: true,
          phone: true, role: true, isActive: true,
          warehouseId: true,
          warehouse: { select: { id: true, name: true, code: true } },
        },
      });

      // Replace UserWarehouse rows if warehouseIds were provided
      if (effectiveRole === 'STOREKEEPER' && rawWarehouseIds.length > 0) {
        await tx.userWarehouse.deleteMany({ where: { userId: req.params.id } });
        await tx.userWarehouse.createMany({
          data: rawWarehouseIds.map((wid, idx) => ({
            userId: req.params.id,
            warehouseId: wid,
            isPrimary: idx === 0,
          })),
          skipDuplicates: true,
        });
      } else if (effectiveRole !== 'STOREKEEPER') {
        // Role changed away from storekeeper — remove all warehouse assignments
        await tx.userWarehouse.deleteMany({ where: { userId: req.params.id } });
      }

      return u;
    });

    await createAuditLog({
      entityType: 'User',
      entityId: req.params.id,
      action: 'UPDATE',
      oldValues: { name: user.name, role: user.role, warehouseId: user.warehouseId },
      newValues: { name, role, warehouseIds: rawWarehouseIds },
      userId: req.user!.id,
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
};

export const deactivateUser = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!user) throw new AppError('User not found', 404);

    // Block deactivation of the protected System Admin account
    if (user.email === PROTECTED_ADMIN_EMAIL) {
      throw new AppError('The System Admin account cannot be deactivated.', 403);
    }

    await prisma.user.update({
      where: { id: req.params.id },
      data: { isActive: false },
    });
    res.json({ message: 'User deactivated' });
  } catch (err) {
    next(err);
  }
};

export const resetPassword = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { newPassword } = req.body;
    if (!newPassword) throw new AppError('New password is required', 400);

    const user = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!user) throw new AppError('User not found', 404);

    // Block password change on the protected System Admin account
    if (user.email === PROTECTED_ADMIN_EMAIL) {
      throw new AppError('The System Admin password cannot be changed.', 403);
    }

    const hash = await bcrypt.hash(newPassword, 12);
    await prisma.user.update({
      where: { id: req.params.id },
      data: { passwordHash: hash },
    });
    res.json({ message: 'Password reset successfully' });
  } catch (err) {
    next(err);
  }
};

/** Get all route assignments for a user (for GM/Admin assignment management) */
export const getUserRouteAssignments = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const assignments = await prisma.routeAssignment.findMany({
      where: { userId: req.params.id },
      include: {
        route: { select: { id: true, name: true, routeCode: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json(assignments);
  } catch (err) { next(err); }
};

/** Get all warehouse assignments for a user */
export const getUserWarehouses = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    // A storekeeper can only see their own assignments; GM/Admin can see any user's
    const targetId = req.params.id;
    if (req.user!.role === 'STOREKEEPER' && req.user!.id !== targetId) {
      throw new AppError('Forbidden', 403);
    }

    const assignments = await prisma.userWarehouse.findMany({
      where: { userId: targetId },
      include: {
        warehouse: { select: { id: true, name: true, code: true, isActive: true } },
      },
      orderBy: [{ isPrimary: 'desc' }, { assignedAt: 'asc' }],
    });
    res.json(assignments);
  } catch (err) { next(err); }
};

/** Add a warehouse assignment to a user (STOREKEEPER only) */
export const addUserWarehouse = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { warehouseId, isPrimary = false } = req.body;
    if (!warehouseId) throw new AppError('warehouseId is required', 400);

    const user = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!user) throw new AppError('User not found', 404);
    if (user.role !== 'STOREKEEPER') throw new AppError('Warehouse assignments are only for STOREKEEPER users', 400);

    const warehouse = await prisma.warehouse.findUnique({ where: { id: warehouseId } });
    if (!warehouse || !warehouse.isActive) throw new AppError('Warehouse not found or inactive', 400);

    // If making this primary, demote existing primary first
    if (isPrimary) {
      await prisma.userWarehouse.updateMany({
        where: { userId: req.params.id, isPrimary: true },
        data: { isPrimary: false },
      });
    }

    const assignment = await prisma.userWarehouse.upsert({
      where: { userId_warehouseId: { userId: req.params.id, warehouseId } },
      create: { userId: req.params.id, warehouseId, isPrimary },
      update: { isPrimary },
    });

    // Keep user.warehouseId in sync with the primary
    if (isPrimary) {
      await prisma.user.update({ where: { id: req.params.id }, data: { warehouseId } });
    } else {
      // If this is the first assignment and no primary exists, make it primary
      const existing = await prisma.userWarehouse.findMany({ where: { userId: req.params.id } });
      if (existing.length === 1) {
        await prisma.userWarehouse.update({ where: { id: assignment.id }, data: { isPrimary: true } });
        await prisma.user.update({ where: { id: req.params.id }, data: { warehouseId } });
      }
    }

    res.status(201).json(assignment);
  } catch (err) { next(err); }
};

/** Remove a warehouse assignment from a user */
export const removeUserWarehouse = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { warehouseId } = req.params;

    const assignment = await prisma.userWarehouse.findUnique({
      where: { userId_warehouseId: { userId: req.params.id, warehouseId } },
    });
    if (!assignment) throw new AppError('Assignment not found', 404);

    // A storekeeper must always keep at least one warehouse — block removing the last one
    const assignmentCount = await prisma.userWarehouse.count({ where: { userId: req.params.id } });
    if (assignmentCount <= 1) {
      throw new AppError(
        'Cannot remove the only warehouse assigned to this storekeeper. Assign another warehouse first.',
        400
      );
    }

    await prisma.userWarehouse.delete({
      where: { userId_warehouseId: { userId: req.params.id, warehouseId } },
    });

    // If the removed assignment was primary, promote another one
    if (assignment.isPrimary) {
      const next = await prisma.userWarehouse.findFirst({ where: { userId: req.params.id }, orderBy: { assignedAt: 'asc' } });
      if (next) {
        await prisma.userWarehouse.update({ where: { id: next.id }, data: { isPrimary: true } });
        await prisma.user.update({ where: { id: req.params.id }, data: { warehouseId: next.warehouseId } });
      } else {
        await prisma.user.update({ where: { id: req.params.id }, data: { warehouseId: null } });
      }
    }

    res.json({ message: 'Warehouse assignment removed' });
  } catch (err) { next(err); }
};
