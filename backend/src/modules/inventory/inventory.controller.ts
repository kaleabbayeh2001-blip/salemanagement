import { Response, NextFunction } from 'express';
import { prisma } from '../../config/database';
import { AppError } from '../../middleware/errorHandler';
import { AuthRequest } from '../../middleware/auth.middleware';
import { createAuditLog, generateNumber } from '../../utils/auditHelper';

// ─── Warehouse resolver ───────────────────────────────────────────────────────
// Resolves the warehouse for inventory operations (GRN, GIN, stock return confirm).
// - If the acting user is a STOREKEEPER:
//     * If they manage one warehouse: uses it automatically.
//     * If they manage multiple: requires explicit warehouseId in the request body.
//     * If none assigned: throws 400.
// - If the acting user is SYSTEM_ADMIN or GENERAL_MANAGER: uses the warehouseId
//   from the request body/query if provided, otherwise falls back to the first
//   active warehouse for backward compatibility.
// Throws a clear 400 if a storekeeper has no warehouse assigned.
async function resolveWarehouse(req: AuthRequest, bodyWarehouseId?: string) {
  const role = req.user!.role;

  if (role === 'STOREKEEPER') {
    const assignments = await prisma.userWarehouse.findMany({
      where: { userId: req.user!.id },
      include: { warehouse: { select: { id: true, name: true, code: true, isActive: true } } },
      orderBy: [{ isPrimary: 'desc' }, { assignedAt: 'asc' }],
    });

    if (assignments.length === 0) {
      throw new AppError('No warehouse assigned to your account. Ask an admin to assign you to a warehouse before performing stock operations.', 400);
    }

    if (assignments.length === 1) {
      const wh = assignments[0].warehouse;
      if (!wh.isActive) throw new AppError(`Your assigned warehouse "${wh.name}" is deactivated. Contact an admin.`, 400);
      return wh;
    }

    // Multiple warehouses — require explicit warehouseId
    if (!bodyWarehouseId) {
      throw new AppError(
        'You manage multiple warehouses. Please specify a warehouseId in your request.',
        400
      );
    }

    const match = assignments.find(a => a.warehouseId === bodyWarehouseId);
    if (!match) throw new AppError('You are not assigned to the specified warehouse.', 403);
    if (!match.warehouse.isActive) throw new AppError(`Warehouse "${match.warehouse.name}" is deactivated.`, 400);
    return match.warehouse;
  }

  // Admin / GM path
  if (bodyWarehouseId) {
    const wh = await prisma.warehouse.findUnique({ where: { id: bodyWarehouseId } });
    if (!wh) throw new AppError('Specified warehouse not found', 404);
    if (!wh.isActive) throw new AppError(`Warehouse "${wh.name}" is deactivated`, 400);
    return wh;
  }

  // Fallback: first active warehouse (preserves existing admin behaviour)
  const fallback = await prisma.warehouse.findFirst({ where: { isActive: true } });
  if (!fallback) throw new AppError('No active warehouse configured', 400);
  return fallback;
}

// ─────────────────────────────────────────────
// ORDERS FOR GIN
// ─────────────────────────────────────────────

export const getOrdersForGIN = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    // Returns APPROVED orders that have not yet been linked to any GIN
    const { routeId } = req.query;
    const where: any = {
      status: { in: ['APPROVED', 'READY_FOR_DELIVERY'] },
      // Exclude orders already covered by a GIN (any status)
      goodsIssues: { none: {} },
    };
    if (routeId) where.routeId = routeId as string;

    const orders = await prisma.order.findMany({
      where,
      include: {
        outlet: { select: { outletCode: true, name: true } },
        route: { select: { name: true, routeCode: true } },
        delivery: { select: { salespersonId: true, salesperson: { select: { name: true } } } },
        items: {
          include: {
            product: { select: { sku: true, name: true, flavor: true } },
          },
        },
      },
      orderBy: { orderDate: 'asc' },
    });

    res.json(orders);
  } catch (err) { next(err); }
};

// ─────────────────────────────────────────────
// INVENTORY READ
// ─────────────────────────────────────────────

export const getInventory = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { warehouseId, productId } = req.query;
    const where: any = {};
    if (productId) where.productId = productId;

    // Storekeepers only see their own warehouse(s) stock
    if (req.user!.role === 'STOREKEEPER') {
      const assignments = await prisma.userWarehouse.findMany({
        where: { userId: req.user!.id },
        select: { warehouseId: true },
      });
      if (assignments.length === 0) {
        return res.json([]); // no warehouse assigned — return empty rather than crashing
      }
      const assignedIds = assignments.map(a => a.warehouseId);
      // If a specific warehouseId was requested, honour it only if assigned
      if (warehouseId && assignedIds.includes(warehouseId as string)) {
        where.warehouseId = warehouseId;
      } else {
        where.warehouseId = { in: assignedIds };
      }
    } else if (warehouseId) {
      where.warehouseId = warehouseId;
    }

    const inventory = await prisma.inventory.findMany({
      where,
      include: {
        product: { include: { brand: true, skuConfig: true } },
        batch: true,
        warehouse: true,
      },
      // FIFO order: oldest received first, tie-break by expiry
      orderBy: [
        { product: { name: 'asc' } },
        { receivedAt: 'asc' },
        { batch: { expiryDate: 'asc' } },
      ],
    });

    const enrichedInventory = inventory.map(inv => ({
      ...inv,
      availableBoxes: inv.qtyBoxes,
      warehouseStock: inv.qtyBoxes,
    }));

    res.json(enrichedInventory);
  } catch (err) { next(err); }
};

export const getInventorySummary = async (_req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const summary = await prisma.inventory.groupBy({
      by: ['productId'],
      _sum: { qtyBoxes: true, qtyPieces: true },
    });

    const products = await prisma.product.findMany({
      where: { id: { in: summary.map(s => s.productId) } },
      include: { brand: true, skuConfig: true },
    });

    const result = summary.map(s => ({
      ...s,
      product: products.find(p => p.id === s.productId),
      availableBoxes: s._sum.qtyBoxes || 0,
      availablePieces: s._sum.qtyPieces || 0,
    }));

    res.json(result);
  } catch (err) { next(err); }
};

export const getBatches = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { productId, expiringInDays } = req.query;
    const where: any = {};
    if (productId) where.productId = productId;
    if (expiringInDays) {
      const cutoff = new Date();
      cutoff.setDate(cutoff.getDate() + parseInt(expiringInDays as string));
      where.expiryDate = { lte: cutoff };
    }

    const batches = await prisma.batch.findMany({
      where,
      include: {
        product: { select: { sku: true, name: true, flavor: true } },
        inventory: { include: { warehouse: true } },
      },
      orderBy: { expiryDate: 'asc' },
    });

    res.json(batches);
  } catch (err) { next(err); }
};

export const getBinCard = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { productId } = req.params;

    const [receipts, issues, adjustments] = await Promise.all([
      prisma.goodsReceiptItem.findMany({
        where: { productId },
        include: {
          goodsReceipt: { select: { grNumber: true, date: true } },
          batch: { select: { batchNumber: true, expiryDate: true } },
        },
      }),
      prisma.goodsIssueItem.findMany({
        where: { productId },
        include: {
          goodsIssue: {
            select: {
              ginNumber: true, date: true,
              salesperson: { select: { name: true } },
            },
          },
          batch: { select: { batchNumber: true, expiryDate: true } },
        },
      }),
      prisma.stockAdjustment.findMany({ where: { productId } }),
    ]);

    res.json({ receipts, issues, adjustments });
  } catch (err) { next(err); }
};

export const getGoodsReceipts = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const receipts = await prisma.goodsReceipt.findMany({
      include: {
        receivedBy: { select: { name: true } },
        items: {
          include: {
            product: { select: { sku: true, name: true } },
            batch: true,
          },
        },
      },
      orderBy: { date: 'desc' },
    });
    res.json(receipts);
  } catch (err) { next(err); }
};

export const getGoodsIssueById = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const gin = await prisma.goodsIssue.findUnique({
      where: { id },
      include: {
        salesperson: { select: { id: true, name: true, employeeCode: true } },
        approvedBy:  { select: { name: true } },
        route:       { select: { name: true } },
        items: {
          include: {
            product: { select: { sku: true, name: true, flavor: true } },
            batch:   { select: { batchNumber: true } },
          },
        },
        orders: {
          include: {
            order: {
              include: {
                outlet: { select: { name: true } },
              },
            },
          },
        },
      },
    });
    if (!gin) throw new AppError('GIN not found', 404);
    res.json(gin);
  } catch (err) { next(err); }
};

export const getGoodsIssues = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const where: any = {};
    if (req.user!.role === 'SALES_PERSON') where.salespersonId = req.user!.id;

    const issues = await prisma.goodsIssue.findMany({
      where,
      include: {
        salesperson: { select: { name: true, employeeCode: true } },
        approvedBy: { select: { name: true } },
        route: { select: { name: true } },
        warehouse: { select: { id: true, name: true, code: true } },
        items: {
          include: {
            product: { select: { sku: true, name: true, flavor: true } },
            batch: true,
          },
        },
        orders: {
          include: {
            order: {
              select: {
                id: true,
                orderNumber: true,
                totalBoxes: true,
                totalValue: true,
                outlet: { select: { outletCode: true, name: true } },
                items: { include: { product: { select: { sku: true, name: true, flavor: true } } } },
              },
            },
          },
        },
      },
      orderBy: { date: 'desc' },
    });
    res.json(issues);
  } catch (err) { next(err); }
};

// ─────────────────────────────────────────────
// RECEIVE GOODS (GRN)
// ─────────────────────────────────────────────

export const receiveGoods = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { supplierName, items, notes } = req.body;
    if (!items?.length) throw new AppError('items are required', 400);

    const count = await prisma.goodsReceipt.count();
    const grNumber = generateNumber('GRN', count);

    const warehouse = await resolveWarehouse(req, req.body.warehouseId);

    const gr = await prisma.$transaction(async (tx) => {
      const receipt = await tx.goodsReceipt.create({
        data: {
          grNumber,
          supplierName,
          receivedById: req.user!.id,
          notes,
          status: 'COMPLETED',
        },
      });

      for (const item of items) {
        // Coerce qtyBoxes to integer — reject floats/NaN early with a clear error
        const qtyBoxes = Math.round(Number(item.qtyBoxes));
        if (!item.productId || isNaN(qtyBoxes) || qtyBoxes <= 0) {
          throw new AppError('Each item must have a valid productId and a positive integer qtyBoxes', 400);
        }
        item.qtyBoxes = qtyBoxes;

        // Generate batch number if not provided
        let batchNumber = item.batchNumber;
        if (!batchNumber) {
          const batchCount = await tx.batch.count();
          batchNumber = `BT-${new Date().getFullYear()}${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(batchCount + 1).padStart(5, '0')}`;
        }

        // Upsert batch (created once; createdAt is the FIFO proxy for existing rows)
        let batch = await tx.batch.findFirst({
          where: { productId: item.productId, batchNumber },
        });
        if (!batch) {
          batch = await tx.batch.create({
            data: {
              productId: item.productId,
              batchNumber,
              mfgDate: item.mfgDate ? new Date(item.mfgDate) : null,
              expiryDate: item.expiryDate ? new Date(item.expiryDate) : null,
              qualityStatus: item.qualityStatus || 'APPROVED',
            },
          });
        }

        await tx.goodsReceiptItem.create({
          data: {
            grId: receipt.id,
            productId: item.productId,
            batchId: batch.id,
            qtyBoxes: item.qtyBoxes,
            unitCost: item.unitCost,
          },
        });

        // FIFO: receivedAt is set ONLY on CREATE (first receipt of this batch into this warehouse).
        // Subsequent receipts increment qtyBoxes but do NOT update receivedAt.
        // This preserves the original FIFO position of each inventory row.
        const now = new Date();
        const existingInv = await tx.inventory.findUnique({
          where: {
            productId_batchId_warehouseId: {
              productId: item.productId,
              batchId: batch.id,
              warehouseId: warehouse!.id,
            },
          },
        });

        if (existingInv) {
          // Existing row: only increment quantity, never touch receivedAt
          await tx.inventory.update({
            where: { id: existingInv.id },
            data: { qtyBoxes: { increment: item.qtyBoxes } },
          });
        } else {
          // New row: set receivedAt to now (immutable FIFO key)
          await tx.inventory.create({
            data: {
              productId: item.productId,
              batchId: batch.id,
              warehouseId: warehouse!.id,
              qtyBoxes: item.qtyBoxes,
              receivedAt: now,
            },
          });
        }
      }

      return receipt;
    });

    await createAuditLog({
      entityType: 'GoodsReceipt',
      entityId: gr.id,
      action: 'CREATE',
      newValues: { grNumber, itemCount: items.length },
      userId: req.user!.id,
    });

    res.status(201).json({ message: 'Goods received successfully', grNumber });
  } catch (err) { next(err); }
};

// ─────────────────────────────────────────────
// ISSUE GOODS (GIN)
// ─────────────────────────────────────────────

export const issueGoods = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { salespersonId, routeId, orderIds = [], items, storekeeperNote, scheduledFor: scheduledForRaw } = req.body;

    // ── Future-dated GIN logic ────────────────────────────────────────────────
    // If scheduledFor is provided and is strictly in the future, the GIN is
    // created with status SCHEDULED. Warehouse stock is reserved immediately
    // (deducted now) so no other GIN can claim it. SP stock credit and order
    // status advancement are deferred until the scheduler fires (see
    // scheduleGINProcessor in src/utils/scheduledGins.ts).
    // If scheduledFor is omitted or is today/past, the existing immediate path
    // runs — 100% unchanged.
    const now = new Date();
    let scheduledFor: Date | null = null;
    if (scheduledForRaw) {
      const parsed = new Date(scheduledForRaw);
      if (isNaN(parsed.getTime())) throw new AppError('scheduledFor must be a valid ISO date', 400);
      // Only treat as scheduled if the date is strictly tomorrow or later
      const startOfTomorrow = new Date(now);
      startOfTomorrow.setHours(0, 0, 0, 0);
      startOfTomorrow.setDate(startOfTomorrow.getDate() + 1);
      if (parsed >= startOfTomorrow) {
        scheduledFor = parsed;
      }
    }
    const isScheduled = scheduledFor !== null;

    if (!salespersonId || !routeId) {
      throw new AppError('salespersonId and routeId are required', 400);
    }
    if (!orderIds?.length && !items?.length) {
      throw new AppError('Either orderIds or manual items selection is required', 400);
    }

    // ── Fix #5: Idempotency guard ─────────────────────────────────────────────
    // Prevent the same order from being issued twice by checking for an existing
    // APPROVED GIN that already covers one of the requested orders.
    // (The DB unique index on GoodsIssueOrder provides the hard constraint;
    //  this check gives a clear human-readable error before hitting the DB.)
    if (orderIds.length > 0) {
      const alreadyIssued = await prisma.goodsIssueOrder.findFirst({
        where: {
          orderId: { in: orderIds },
          // Block regardless of GIN status — a PENDING GIN also locks the order
        },
        include: { goodsIssue: { select: { ginNumber: true, status: true } } },
      });
      if (alreadyIssued) {
        throw new AppError(
          `Order is already linked to GIN ${alreadyIssued.goodsIssue.ginNumber} (status: ${alreadyIssued.goodsIssue.status}). Cannot issue the same order twice.`,
          409
        );
      }
    }

    // Aggregate required qty per product
    const productQtyMap: Record<string, number> = {};

    if (orderIds.length > 0) {
      const orders = await prisma.order.findMany({
        where: { id: { in: orderIds } },
        include: { items: true },
      });

      if (orders.length !== orderIds.length) {
        throw new AppError('One or more orders were not found', 404);
      }

      for (const order of orders) {
        if (order.routeId !== routeId) {
          throw new AppError(`Order ${order.orderNumber} does not belong to the selected route`, 400);
        }
        if (!['APPROVED', 'READY_FOR_DELIVERY'].includes(order.status)) {
          throw new AppError(
            `Order ${order.orderNumber} must be APPROVED or READY_FOR_DELIVERY to be issued (current: ${order.status})`,
            400
          );
        }
      }

      for (const order of orders) {
        for (const item of order.items) {
          productQtyMap[item.productId] = (productQtyMap[item.productId] || 0) + item.qtyBoxes;
        }
      }
    }

    if (items?.length) {
      for (const item of items) {
        if (!item.productId || !item.qtyBoxes) {
          throw new AppError('Each manual item must have productId and qtyBoxes', 400);
        }
        productQtyMap[item.productId] = (productQtyMap[item.productId] || 0) + item.qtyBoxes;
      }
    }

    let warehouse = await resolveWarehouse(req, req.body.warehouseId);
    if (!warehouse) throw new AppError('No warehouse configured', 400);

    const count = await prisma.goodsIssue.count();
    const ginNumber = generateNumber('GIN', count);

    const gin = await prisma.$transaction(async (tx) => {
      // ── FIFO batch allocation (inside transaction) ────────────────────────
      // Moved inside the transaction so the inventory read and the deduction
      // are a single atomic unit. Two concurrent GINs can no longer both read
      // the same stock value and both pass the sufficiency check — the second
      // transaction will see the already-decremented value from the first.
      // Order: oldest receipt first (FIFO), tie-break by earliest expiry (FEFO).
      const ginItems: { productId: string; batchId: string; qtyBoxes: number }[] = [];

      for (const [productId, totalQtyNeeded] of Object.entries(productQtyMap)) {
        const invRows = await tx.inventory.findMany({
          where: { productId, warehouseId: warehouse!.id, qtyBoxes: { gt: 0 } },
          include: { batch: true },
          orderBy: [
            { receivedAt: 'asc' },             // FIFO: oldest receipt first
            { batch: { expiryDate: 'asc' } },  // tie-break: earlier expiry within same day
          ],
        });

        let remaining = totalQtyNeeded;
        for (const inv of invRows) {
          if (remaining <= 0) break;
          const take = Math.min(inv.qtyBoxes, remaining);
          ginItems.push({ productId, batchId: inv.batchId, qtyBoxes: take });
          remaining -= take;
        }

        if (remaining > 0) {
          const product = await tx.product.findUnique({ where: { id: productId }, select: { name: true, sku: true } });
          throw new AppError(
            `Insufficient warehouse stock for ${product?.name || productId}: need ${totalQtyNeeded}, available ${totalQtyNeeded - remaining}`,
            400
          );
        }
      }
      // ─────────────────────────────────────────────────────────────────────

      const goodsIssue = await tx.goodsIssue.create({
        data: {
          ginNumber,
          salespersonId,
          routeId,
          storekeeperNote,
          warehouseId: warehouse!.id,   // record which warehouse this GIN issued FROM
          scheduledFor: scheduledFor ?? null,
          // SCHEDULED GINs are not yet approved — stock is reserved but SP hasn't received it.
          // Immediate GINs (no scheduledFor) are approved right away, exactly as before.
          status: isScheduled ? 'SCHEDULED' : 'APPROVED',
          approvedById: isScheduled ? null : req.user!.id,
          items: { create: ginItems },
          orders: { create: orderIds.map((orderId: string) => ({ orderId })) },
        },
      });

      // ── Always deduct warehouse stock (reserve it) ────────────────────────
      // For SCHEDULED GINs: stock leaves the warehouse now so it can't be
      // double-issued. It will be credited to the SP when the scheduler runs.
      // For immediate GINs: same as before — deduct + credit in one shot.
      for (const item of ginItems) {
        // Re-fetch inside the same transaction to get the post-allocation qty
        const inv = await tx.inventory.findFirst({
          where: { productId: item.productId, batchId: item.batchId, warehouseId: warehouse!.id },
        });
        if (!inv) {
          throw new AppError(`Inventory record not found for product ${item.productId}`, 400);
        }
        if (inv.qtyBoxes < item.qtyBoxes) {
          throw new AppError(
            `Insufficient stock for product ${item.productId}: warehouse has ${inv.qtyBoxes} boxes, GIN requires ${item.qtyBoxes}`,
            400
          );
        }

        await tx.inventory.update({
          where: { id: inv.id },
          data: { qtyBoxes: { decrement: item.qtyBoxes } },
        });

        // ── Immediate GINs only: credit SP stock right now ────────────────
        if (!isScheduled) {
          await tx.salespersonStock.upsert({
            where: {
              salespersonId_productId_batchId: {
                salespersonId,
                productId: item.productId,
                batchId: item.batchId,
              },
            },
            create: {
              salespersonId,
              productId: item.productId,
              batchId: item.batchId,
              qtyBoxes: item.qtyBoxes,
            },
            update: {
              qtyBoxes: { increment: item.qtyBoxes },
            },
          });
        }
      }

      // ── Immediate GINs only: advance orders to READY_FOR_DELIVERY ─────────
      // Scheduled GINs leave orders in APPROVED until the scheduler fires.
      if (!isScheduled && orderIds.length > 0) {
        const ordersToAdvance = await tx.order.findMany({
          where: { id: { in: orderIds }, status: 'APPROVED' },
          select: { id: true, status: true },
        });

        for (const order of ordersToAdvance) {
          await tx.order.update({
            where: { id: order.id },
            data: { status: 'READY_FOR_DELIVERY' },
          });
          await tx.orderStatusLog.create({
            data: {
              orderId: order.id,
              fromStatus: 'APPROVED',
              toStatus: 'READY_FOR_DELIVERY',
              userId: req.user!.id,
              notes: `Stock issued via GIN ${ginNumber}`,
            },
          });
        }
      }

      return { goodsIssue, ginItemCount: ginItems.length };
    });

    await createAuditLog({
      entityType: 'GoodsIssue',
      entityId: gin.goodsIssue.id,
      action: isScheduled ? 'CREATE_SCHEDULED' : 'CREATE_AND_APPROVE',
      newValues: {
        ginNumber,
        status: isScheduled ? 'SCHEDULED' : 'APPROVED',
        scheduledFor: scheduledFor?.toISOString() ?? null,
        itemCount: gin.ginItemCount,
        hasManualItems: items?.length > 0,
      },
      userId: req.user!.id,
    });

    const message = isScheduled
      ? `GIN created and scheduled for ${scheduledFor!.toISOString().split('T')[0]}. Warehouse stock reserved.`
      : 'GIN created and approved successfully, stock deducted';

    res.status(201).json({ message, ginNumber, id: gin.goodsIssue.id, status: isScheduled ? 'SCHEDULED' : 'APPROVED' });
  } catch (err) { next(err); }
};

// ─────────────────────────────────────────────
// APPROVE GIN (legacy PENDING GINs only)
//
// Fix #2: This endpoint is now a PURE STATUS TRANSITION.
// It no longer moves warehouse stock or credits SalespersonStock.
// Stock deduction is handled exclusively inside issueGoods() at GIN creation time.
//
// This function exists to:
//  - Guard against re-approving an already-APPROVED GIN
//  - Advance linked orders to READY_FOR_DELIVERY
//  - Record the approvedById and audit trail
// ─────────────────────────────────────────────

export const approveGoodsIssue = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const gin = await prisma.goodsIssue.findUnique({
      where: { id },
      include: {
        items: true,
        orders: { select: { orderId: true } },
      },
    });
    if (!gin) throw new AppError('GIN not found', 404);
    if (gin.status !== 'PENDING') throw new AppError('GIN is not in PENDING status', 400);

    // Pure status update — no stock movement
    await prisma.$transaction(async (tx) => {
      await tx.goodsIssue.update({
        where: { id },
        data: {
          status: 'APPROVED',
          approvedById: req.user!.id,
        },
      });

      // Advance any linked orders still in APPROVED status
      const linkedOrderIds = gin.orders.map(o => o.orderId);
      if (linkedOrderIds.length > 0) {
        const ordersToAdvance = await tx.order.findMany({
          where: { id: { in: linkedOrderIds }, status: 'APPROVED' },
          select: { id: true },
        });

        for (const order of ordersToAdvance) {
          await tx.order.update({
            where: { id: order.id },
            data: { status: 'READY_FOR_DELIVERY' },
          });
          await tx.orderStatusLog.create({
            data: {
              orderId: order.id,
              fromStatus: 'APPROVED',
              toStatus: 'READY_FOR_DELIVERY',
              userId: req.user!.id,
              notes: `GIN ${gin.ginNumber} approved`,
            },
          });
        }
      }
    });

    await createAuditLog({
      entityType: 'GoodsIssue',
      entityId: id,
      action: 'APPROVE',
      newValues: { status: 'APPROVED', approvedBy: req.user!.id },
      userId: req.user!.id,
    });

    res.json({ message: 'GIN approved, orders marked Ready for Delivery' });
  } catch (err) { next(err); }
};

// ─────────────────────────────────────────────
// STOCK ADJUSTMENT
// ─────────────────────────────────────────────

export const adjustStock = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { productId, batchId, warehouseId, salespersonId, adjustQty: rawAdjustQty, reason, notes } = req.body;
    const adjustQty = rawAdjustQty !== undefined ? Math.round(Number(rawAdjustQty)) : undefined;

    // Either warehouseId (warehouse adjustment) or salespersonId (SP stock adjustment) is required.
    if (!productId || (!warehouseId && !salespersonId) || adjustQty === undefined || isNaN(adjustQty) || !reason) {
      throw new AppError(
        'productId, adjustQty (integer), reason, and either warehouseId or salespersonId are required',
        400
      );
    }

    await prisma.$transaction(async (tx) => {
      // Always create an audit record — warehouseId is null for SP adjustments (by schema design)
      await tx.stockAdjustment.create({
        data: {
          productId,
          batchId:      batchId      ?? null,
          warehouseId:  warehouseId  ?? null,
          salespersonId: salespersonId ?? null,  // populated for SP adjustments
          adjustQty,
          reason,
          notes,
          adjustedBy: req.user!.id,
        },
      });

      if (warehouseId) {
        // ── Path A: Warehouse inventory adjustment (existing behaviour, unchanged) ──
        if (batchId) {
          const inv = await tx.inventory.findFirst({ where: { productId, batchId, warehouseId } });
          if (inv) {
            if (inv.qtyBoxes + adjustQty < 0) {
              throw new AppError(
                `Adjustment of ${adjustQty} boxes would make warehouse stock negative (current: ${inv.qtyBoxes} boxes). Reduce the adjustment quantity.`,
                400
              );
            }
            await tx.inventory.update({
              where: { id: inv.id },
              data: { qtyBoxes: { increment: adjustQty } },
            });
          }
        }
      } else if (salespersonId) {
        // ── Path B: Salesperson stock adjustment (new) ────────────────────────
        // Allows storekeepers / GM / admins to correct a salesperson's carried
        // stock after a physical count discrepancy, damaged goods, etc.
        // batchId is required here so we know exactly which batch row to adjust.
        if (!batchId) {
          throw new AppError('batchId is required for salesperson stock adjustments', 400);
        }

        const spStock = await tx.salespersonStock.findFirst({
          where: { salespersonId, productId, batchId },
        });
        if (!spStock) {
          throw new AppError(
            'Salesperson stock record not found for this product/batch combination',
            404
          );
        }
        if (spStock.qtyBoxes + adjustQty < 0) {
          throw new AppError(
            `Adjustment of ${adjustQty} boxes would make salesperson stock negative (current: ${spStock.qtyBoxes} boxes). Reduce the adjustment quantity.`,
            400
          );
        }
        await tx.salespersonStock.update({
          where: { id: spStock.id },
          data: { qtyBoxes: { increment: adjustQty } },
        });
      }
    });

    await createAuditLog({
      entityType: warehouseId ? 'Inventory' : 'SalespersonStock',
      entityId: productId,
      action: 'ADJUST',
      newValues: {
        adjustQty,
        reason,
        target: warehouseId ? 'WAREHOUSE' : 'SALESPERSON',
        warehouseId: warehouseId ?? null,
        salespersonId: salespersonId ?? null,
      },
      userId: req.user!.id,
    });

    res.json({ message: 'Stock adjusted successfully' });
  } catch (err) { next(err); }
};

// ─────────────────────────────────────────────
// LIST STOCK ADJUSTMENTS (GM / Admin visibility)
// ─────────────────────────────────────────────

export const getStockAdjustments = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const {
      salespersonId,
      warehouseId,
      productId,
      reason,
      startDate,
      endDate,
      page  = '1',
      limit = '50',
    } = req.query;

    const where: any = {};

    if (salespersonId) where.salespersonId = salespersonId as string;
    if (warehouseId)   where.warehouseId   = warehouseId as string;
    if (productId)     where.productId     = productId as string;
    if (reason)        where.reason        = reason as string;
    if (startDate && endDate) {
      where.createdAt = {
        gte: new Date(`${startDate}T00:00:00.000Z`),
        lte: new Date(`${endDate}T23:59:59.999Z`),
      };
    }

    const skip = (parseInt(page as string) - 1) * parseInt(limit as string);
    const take = parseInt(limit as string);

    const [adjustments, total] = await Promise.all([
      prisma.stockAdjustment.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        include: {
          adjustedByUser: { select: { id: true, name: true, employeeCode: true, role: true } },
          salesperson:    { select: { id: true, name: true, employeeCode: true } },
        },
      }),
      prisma.stockAdjustment.count({ where }),
    ]);

    // Enrich with product and batch info, and label type clearly
    const productIds = [...new Set(adjustments.map(a => a.productId))];
    const batchIds   = [...new Set(adjustments.map(a => a.batchId).filter(Boolean))] as string[];

    const [products, batches] = await Promise.all([
      prisma.product.findMany({
        where: { id: { in: productIds } },
        select: { id: true, name: true, sku: true },
      }),
      batchIds.length > 0
        ? prisma.batch.findMany({
            where: { id: { in: batchIds } },
            select: { id: true, batchNumber: true, expiryDate: true },
          })
        : Promise.resolve([]),
    ]);

    const productMap = new Map(products.map(p => [p.id, p]));
    const batchMap   = new Map(batches.map(b => [b.id, b]));

    const enriched = adjustments.map(adj => ({
      id:           adj.id,
      type:         adj.warehouseId ? 'WAREHOUSE' : 'SALESPERSON',
      product:      productMap.get(adj.productId) ?? { id: adj.productId, name: null, sku: null },
      batch:        adj.batchId ? (batchMap.get(adj.batchId) ?? null) : null,
      warehouseId:  adj.warehouseId,
      salesperson:  (adj as any).salesperson ?? null,   // null for warehouse adjustments
      adjustQty:    adj.adjustQty,
      reason:       adj.reason,
      notes:        adj.notes,
      adjustedBy:   adj.adjustedByUser,
      createdAt:    adj.createdAt,
    }));

    res.json({
      data:  enriched,
      total,
      page:  parseInt(page as string),
      limit: take,
    });
  } catch (err) { next(err); }
};

// ─────────────────────────────────────────────
// SALESPERSON STOCK (live van/carried stock)
// ─────────────────────────────────────────────

// ── Stock grouped by the storekeeper who issued it (for SP return page) ───────
export const getSalespersonStockGroupedByStorekeeper = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const salespersonId = req.user!.id;

    // 1. All live SP stock rows with product + batch info
    const stockRows = await prisma.salespersonStock.findMany({
      where: { salespersonId, qtyBoxes: { gt: 0 } },
      include: {
        product: { select: { id: true, name: true, sku: true, flavor: true } },
        batch:   { select: { id: true, batchNumber: true, expiryDate: true } },
      },
    });

    if (stockRows.length === 0) {
      return res.json([]);
    }

    // 2. For each unique productId+batchId pair, find the latest confirmed GIN
    //    that issued it to this SP, and get that GIN's storekeeper + warehouse.
    const pairKeys = [...new Set(stockRows.map(r => `${r.productId}|${r.batchId}`))];

    // Fetch all approved GIN items for this SP in one query
    const ginItems = await prisma.goodsIssueItem.findMany({
      where: {
        productId: { in: [...new Set(stockRows.map(r => r.productId))] },
        batchId:   { in: [...new Set(stockRows.map(r => r.batchId))] },
        goodsIssue: {
          salespersonId,
          status: 'APPROVED',
        },
      },
      include: {
        goodsIssue: {
          select: {
            id: true,
            date: true,
            approvedById: true,
            warehouseId: true,
            warehouse: { select: { id: true, name: true } },
            approvedBy: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        },
      },
      orderBy: { goodsIssue: { date: 'desc' } },
    });

    // 3. Build a map: "productId|batchId" → storekeeper + warehouse from latest GIN
    const pairToSK = new Map<string, { id: string; name: string; warehouse: { id: string; name: string } | null }>();

    for (const key of pairKeys) {
      const [productId, batchId] = key.split('|');
      // Find the most recent GIN item for this pair that has an approver
      const match = ginItems.find(
        gi =>
          gi.productId === productId &&
          gi.batchId === batchId &&
          (gi.goodsIssue.warehouseId || gi.goodsIssue.approvedById)
      );
      if (match?.goodsIssue) {
        const g = match.goodsIssue;
        // Prefer the warehouse recorded on the GIN; fall back to the approver's primary
        let wh = g.warehouse ?? null;
        if (!wh && g.approvedById) {
          const aw = await prisma.userWarehouse.findFirst({
            where: { userId: g.approvedById },
            include: { warehouse: { select: { id: true, name: true } } },
            orderBy: [{ isPrimary: 'desc' }, { assignedAt: 'asc' }],
          });
          wh = aw?.warehouse ?? null;
        }
        pairToSK.set(key, {
          id:        g.approvedById ?? '__unassigned__',
          name:      g.approvedBy?.name ?? 'Storekeeper',
          warehouse: wh,
        });
      }
    }

    // 4. Group stock rows by storekeeper
    // Products with no traceable storekeeper go into an "Unknown" group
    const groups = new Map<
      string,
      {
        storekeeper: { id: string; name: string } | null;
        warehouse:   { id: string; name: string } | null;
        products:    Map<string, { product: typeof stockRows[0]['product']; totalBoxes: number }>;
      }
    >();

    const UNKNOWN_KEY = '__unknown__';

    for (const row of stockRows) {
      const key   = `${row.productId}|${row.batchId}`;
      const skInfo = pairToSK.get(key);
      const groupKey = skInfo ? skInfo.id : UNKNOWN_KEY;

      if (!groups.has(groupKey)) {
        groups.set(groupKey, {
          storekeeper: skInfo ? { id: skInfo.id, name: skInfo.name } : null,
          warehouse:   skInfo?.warehouse ?? null,
          products:    new Map(),
        });
      }

      const group = groups.get(groupKey)!;
      const existing = group.products.get(row.productId);
      if (existing) {
        existing.totalBoxes += row.qtyBoxes;
      } else {
        group.products.set(row.productId, { product: row.product, totalBoxes: row.qtyBoxes });
      }
    }

    // 5. Serialise to array
    const result = [...groups.entries()].map(([, g]) => ({
      storekeeper: g.storekeeper,
      warehouse:   g.warehouse,
      products:    [...g.products.values()],
    }));

    res.json(result);
  } catch (err) { next(err); }
};

export const getSalespersonStock = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { salespersonId } = req.query;

    const targetId =
      req.user!.role === 'SALES_PERSON'
        ? req.user!.id
        : (salespersonId as string | undefined);

    const where: any = { qtyBoxes: { gt: 0 } };
    if (targetId) where.salespersonId = targetId;

    const stock = await prisma.salespersonStock.findMany({
      where,
      include: {
        salesperson: { select: { id: true, name: true, employeeCode: true } },
        product: {
          select: {
            id: true, sku: true, name: true, flavor: true, isActive: true,
            brand: { select: { name: true } },
            skuConfig: {
              select: {
                purchasePrice: true, minimumBoxes: true, uom: true,
                priceTiers: { select: { tier: true, price: true } },
              },
            },
          },
        },
        // Fix #6: Include mfgDate, expiryDate, createdAt (receipt proxy) on batch
        batch: {
          select: {
            batchNumber: true,
            mfgDate: true,
            expiryDate: true,
            createdAt: true,       // batch registration date = reliable receipt proxy
            inventory: {
              select: { receivedAt: true },
              orderBy: { receivedAt: 'asc' },
              take: 1,             // earliest inventory row for this batch
            },
          },
        },
      },
      orderBy: [{ salesperson: { name: 'asc' } }, { product: { name: 'asc' } }],
    });

    const enriched = stock.map((row) => ({
      ...row,
      isBelowMinimum:
        (row.product.skuConfig?.minimumBoxes ?? 0) > 0 &&
        row.qtyBoxes <= (row.product.skuConfig?.minimumBoxes ?? 0),
      // Flatten receivedAt from the first inventory row for convenience
      receivedAt: (row.batch as any).inventory?.[0]?.receivedAt ?? null,
    }));

    res.json(enriched);
  } catch (err) { next(err); }
};

export const getSalespersonStockById = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;

    if (req.user!.role === 'SALES_PERSON' && req.user!.id !== id) {
      throw new AppError('You can only view your own stock', 403);
    }

    const stock = await prisma.salespersonStock.findMany({
      where: { salespersonId: id, qtyBoxes: { gt: 0 } },
      include: {
        salesperson: { select: { id: true, name: true, employeeCode: true } },
        product: {
          select: {
            id: true, sku: true, name: true, flavor: true, isActive: true,
            brand: { select: { name: true } },
            skuConfig: {
              select: {
                purchasePrice: true, minimumBoxes: true, uom: true,
                priceTiers: { select: { tier: true, price: true } },
              },
            },
          },
        },
        // Fix #6: Include mfgDate, expiryDate, createdAt (receipt proxy) on batch
        batch: {
          select: {
            batchNumber: true,
            mfgDate: true,
            expiryDate: true,
            createdAt: true,
            inventory: {
              select: { receivedAt: true },
              orderBy: { receivedAt: 'asc' },
              take: 1,
            },
          },
        },
      },
      orderBy: { product: { name: 'asc' } },
    });

    const enriched = stock.map((row) => ({
      ...row,
      isBelowMinimum:
        (row.product.skuConfig?.minimumBoxes ?? 0) > 0 &&
        row.qtyBoxes <= (row.product.skuConfig?.minimumBoxes ?? 0),
      receivedAt: (row.batch as any).inventory?.[0]?.receivedAt ?? null,
    }));

    res.json(enriched);
  } catch (err) { next(err); }
};

// ─────────────────────────────────────────────
// STOCK ALERTS
// ─────────────────────────────────────────────

export const getStockAlerts = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { resolved } = req.query;
    const where: any = {};

    if (resolved === 'true') {
      where.isResolved = true;
    } else {
      where.isResolved = false;
    }

    // SALES_PERSON only sees their own stock alerts
    if (req.user!.role === 'SALES_PERSON') {
      where.salespersonId = req.user!.id;
    }

    const alerts = await prisma.stockAlert.findMany({
      where,
      include: {
        salesperson: { select: { id: true, name: true, employeeCode: true } },
        product: {
          include: {
            brand: { select: { name: true } },
            skuConfig: { select: { minimumBoxes: true, uom: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json(alerts);
  } catch (err) { next(err); }
};

export const resolveStockAlert = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;

    const alert = await prisma.stockAlert.findUnique({ where: { id } });
    if (!alert) throw new AppError('Stock alert not found', 404);
    if (alert.isResolved) throw new AppError('Alert is already resolved', 400);

    await prisma.stockAlert.update({
      where: { id },
      data: {
        isResolved: true,
        resolvedAt: new Date(),
        resolvedById: req.user!.id,
      },
    });

    res.json({ message: 'Stock alert resolved' });
  } catch (err) { next(err); }
};

// ─────────────────────────────────────────────
// RECONCILIATION (Fix #7)
//
// Read-only endpoint. Computes expected SP stock from source events
// (approved GIN credits minus delivery debits minus SP direct sales)
// and compares to the live SalespersonStock balance.
// Never auto-corrects balances — returns a diff report for admin review.
// ─────────────────────────────────────────────

export const reconcileSalespersonStock = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params; // salespersonId

    const salesperson = await prisma.user.findUnique({
      where: { id },
      select: { id: true, name: true, employeeCode: true, role: true },
    });
    if (!salesperson) throw new AppError('User not found', 404);
    if (salesperson.role !== 'SALES_PERSON') {
      throw new AppError('Reconciliation is only available for SALES_PERSON users', 400);
    }

    // 1. All approved GIN items credited to this SP (by product + batch)
    const ginItems = await prisma.goodsIssueItem.findMany({
      where: {
        goodsIssue: { salespersonId: id, status: 'APPROVED' },
      },
      include: {
        batch: { select: { batchNumber: true, expiryDate: true, mfgDate: true } },
        product: { select: { name: true, sku: true } },
      },
    });

    // 2. All delivery debits (deliveredBoxes) from DELIVERED or PARTIALLY_DELIVERED deliveries
    const deliveryItems = await prisma.deliveryItem.findMany({
      where: {
        delivery: {
          salespersonId: id,
          status: { in: ['DELIVERED', 'PARTIALLY_DELIVERED'] },
        },
      },
      include: {
        orderItem: { select: { productId: true } },
        delivery: { select: { id: true } },
      },
    });

    // 3. SP direct sales (StockAdjustment with reason 'SP_DIRECT_SALE' for this SP)
    // Use salespersonId (whose stock was affected), not adjustedBy (who wrote the record).
    // An admin correcting SP stock via adjustStock would have a different adjustedBy
    // but the same salespersonId — so adjustedBy would miss those corrections.
    const spDirectSales = await prisma.stockAdjustment.findMany({
      where: {
        salespersonId: id,
        reason: 'SP_DIRECT_SALE',
        adjustQty: { lt: 0 }, // debits are negative
      },
    });

    // 4. Live SalespersonStock rows for this SP
    const liveStock = await prisma.salespersonStock.findMany({
      where: { salespersonId: id },
      include: {
        batch: { select: { batchNumber: true, expiryDate: true, mfgDate: true } },
        product: { select: { name: true, sku: true } },
      },
    });

    // Aggregate credits by (productId, batchId)
    type StockKey = string; // `${productId}:${batchId}`
    const credits = new Map<StockKey, { productId: string; batchId: string; qty: number }>();
    for (const item of ginItems) {
      const key: StockKey = `${item.productId}:${item.batchId}`;
      const existing = credits.get(key);
      if (existing) {
        existing.qty += item.qtyBoxes;
      } else {
        credits.set(key, { productId: item.productId, batchId: item.batchId, qty: item.qtyBoxes });
      }
    }

    // Aggregate delivery debits by (productId, batchId)
    // DeliveryItem now stores batchId (the primary batch deducted via FEFO).
    // Legacy rows (before this fix) have batchId = null — those fall back to product-level totals.
    const deliveryDebitsByBatch   = new Map<StockKey, number>();
    const deliveryDebitsByProduct = new Map<string, number>();  // fallback for legacy null-batch rows
    for (const di of deliveryItems) {
      if (!di.orderItem?.productId) continue;
      if (di.batchId) {
        // New rows: aggregate per (productId, batchId)
        const key: StockKey = `${di.orderItem.productId}:${di.batchId}`;
        deliveryDebitsByBatch.set(key, (deliveryDebitsByBatch.get(key) ?? 0) + di.deliveredBoxes);
      } else {
        // Legacy rows: aggregate by product only (less precise but still counts)
        deliveryDebitsByProduct.set(
          di.orderItem.productId,
          (deliveryDebitsByProduct.get(di.orderItem.productId) ?? 0) + di.deliveredBoxes,
        );
      }
    }

    // Aggregate SP direct sales by (productId, batchId)
    const directSaleDebits = new Map<StockKey, number>();
    for (const adj of spDirectSales) {
      if (!adj.batchId) continue;
      const key: StockKey = `${adj.productId}:${adj.batchId}`;
      const current = directSaleDebits.get(key) ?? 0;
      directSaleDebits.set(key, current + Math.abs(adj.adjustQty)); // stored as negative, convert to positive
    }

    // Build reconciliation lines from the union of all known (productId, batchId) keys
    const allKeys = new Set<StockKey>([
      ...credits.keys(),
      ...liveStock.map(s => `${s.productId}:${s.batchId}`),
    ]);

    const lines = [];
    for (const key of allKeys) {
      const [productId, batchId] = key.split(':');

      const creditEntry    = credits.get(key);
      const liveEntry      = liveStock.find(s => s.productId === productId && s.batchId === batchId);
      const directSale     = directSaleDebits.get(key) ?? 0;
      const deliveryDebit  = deliveryDebitsByBatch.get(key) ?? 0;
      // Legacy rows that had no batchId are spread across products proportionally — just informational
      const legacyDebit    = deliveryDebitsByProduct.get(productId) ?? 0;

      const credited    = creditEntry?.qty ?? 0;
      // expected = what the SP should have: GIN credits - delivery debits - direct sales
      // NOTE: Do NOT clamp to 0. A negative expected means more was deducted than issued,
      // which is a real data problem that must surface as a DEFICIT — not be hidden as OK.
      const expected    = credited - deliveryDebit - directSale;
      const actual      = liveEntry?.qtyBoxes ?? 0;
      const discrepancy = actual - expected;

      lines.push({
        productId,
        productName: null as string | null,
        productSku:  null as string | null,
        batchId,
        batchNumber: liveEntry?.batch.batchNumber ?? null,
        expiryDate:  liveEntry?.batch.expiryDate  ?? null,
        mfgDate:     liveEntry?.batch.mfgDate      ?? null,
        credited,
        deliveryDebit,
        legacyDebitTotal: legacyDebit > 0 ? legacyDebit : undefined, // only shown when legacy rows exist
        spDirectSales: directSale,
        expected,
        actual,
        discrepancy,
        status: discrepancy === 0 ? 'OK' : discrepancy > 0 ? 'SURPLUS' : 'DEFICIT',
      });
    }

    // Enrich with product names in one query
    const productIds = [...new Set(lines.map(l => l.productId))];
    const products = await prisma.product.findMany({
      where: { id: { in: productIds } },
      select: { id: true, name: true, sku: true },
    });
    const productMap = new Map(products.map(p => [p.id, p]));
    for (const line of lines) {
      const p = productMap.get(line.productId);
      line.productName = p?.name ?? line.productId;
      line.productSku = p?.sku ?? null;
    }

    const linesOk = lines.filter(l => l.status === 'OK').length;
    const linesSurplus = lines.filter(l => l.status === 'SURPLUS').length;
    const linesDeficit = lines.filter(l => l.status === 'DEFICIT').length;

    res.json({
      salespersonId: id,
      salesperson: { name: salesperson.name, employeeCode: salesperson.employeeCode },
      generatedAt: new Date().toISOString(),
      note: 'Expected = GIN credits − delivery debits (per batch) − SP direct sales. Legacy delivery rows without a batchId (before the batchId fix) are shown as legacyDebitTotal and excluded from per-batch expected.',
      lines,
      summary: {
        totalLines: lines.length,
        linesOk,
        linesSurplus,
        linesDeficit,
        hasDiscrepancy: linesSurplus + linesDeficit > 0,
      },
    });
  } catch (err) { next(err); }
};

// ─────────────────────────────────────────────
// SALESPERSON END-OF-DAY STOCK RETURN
// ─────────────────────────────────────────────
//
// Called when a salesperson physically returns unsold stock to the warehouse.
//
// Per item the system:
//   1. Finds the SP's SalespersonStock rows for that product (FEFO: oldest expiry first)
//   2. Deducts the returned qty from those rows (errors if SP holds less than requested)
//   3. Credits the matching Inventory row in the warehouse (same batch)
//      If no warehouse Inventory row exists for a batch yet, it is created.
//   4. Writes a StockAdjustment record (reason SP_RETURN, negative qty) for audit
//
// All writes are inside a single prisma.$transaction — either everything commits
// or nothing does.
//
// Who can call: STOREKEEPER, GENERAL_MANAGER, SYSTEM_ADMIN
// ─────────────────────────────────────────────

export const returnSalespersonStock = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const {
      salespersonId,
      warehouseId: rawWarehouseId,
      items,
      notes,
    } = req.body as {
      salespersonId?: string;
      warehouseId?: string;
      items?: { productId: string; qtyBoxes: number }[];
      notes?: string;
    };

    if (!salespersonId) throw new AppError('salespersonId is required', 400);
    if (!items || !Array.isArray(items) || items.length === 0) {
      throw new AppError('items array is required and must not be empty', 400);
    }
    for (const item of items) {
      if (!item.productId) throw new AppError('Each item must have productId', 400);
      const qty = Math.round(Number(item.qtyBoxes));
      if (!qty || qty <= 0) throw new AppError(`qtyBoxes for product ${item.productId} must be a positive integer`, 400);
      item.qtyBoxes = qty; // normalise to integer
    }

    // Verify salesperson exists and is a SALES_PERSON
    const salesperson = await prisma.user.findUnique({
      where: { id: salespersonId },
      select: { id: true, name: true, employeeCode: true, role: true },
    });
    if (!salesperson) throw new AppError('Salesperson not found', 404);
    if (salesperson.role !== 'SALES_PERSON') throw new AppError('User is not a salesperson', 400);

    // Resolve warehouse — accept explicit warehouseId or fall back to the first (and usually only) warehouse
    let warehouse;
    if (rawWarehouseId) {
      warehouse = await prisma.warehouse.findUnique({ where: { id: rawWarehouseId } });
      if (!warehouse) throw new AppError('Warehouse not found', 404);
    } else {
      warehouse = await resolveWarehouse(req);
      if (!warehouse) throw new AppError('No warehouse configured', 500);
    }

    // ── Validate that the SP actually holds enough of each product before touching the DB ──
    // (Read outside the transaction for a quick pre-flight check; the transaction will
    //  enforce the final guard so there is no TOCTOU risk in production.)
    for (const item of items) {
      const agg = await prisma.salespersonStock.aggregate({
        where: { salespersonId, productId: item.productId, qtyBoxes: { gt: 0 } },
        _sum: { qtyBoxes: true },
      });
      const held = agg._sum.qtyBoxes ?? 0;
      if (held < item.qtyBoxes) {
        const product = await prisma.product.findUnique({ where: { id: item.productId }, select: { name: true, sku: true } });
        throw new AppError(
          `Cannot return ${item.qtyBoxes} boxes of ${product?.name || item.productId}: salesperson only holds ${held} boxes`,
          400
        );
      }
    }

    // ── Atomic transaction: deduct SP stock (FEFO), credit warehouse, write audit rows ──
    const result = await prisma.$transaction(async (tx) => {
      const processed: { productId: string; batchId: string; qty: number }[] = [];

      for (const item of items) {
        let remaining = item.qtyBoxes;

        // FEFO: return oldest-expiry batches first (mirrors the order they were consumed)
        const spRows = await tx.salespersonStock.findMany({
          where: { salespersonId, productId: item.productId, qtyBoxes: { gt: 0 } },
          include: { batch: { select: { expiryDate: true } } },
          orderBy: { batch: { expiryDate: 'asc' } },
        });

        // Final stock sufficiency guard inside the transaction
        const totalHeld = spRows.reduce((sum, r) => sum + r.qtyBoxes, 0);
        if (totalHeld < item.qtyBoxes) {
          const product = await tx.product.findUnique({ where: { id: item.productId }, select: { name: true } });
          throw new AppError(
            `Cannot return ${item.qtyBoxes} boxes of ${product?.name || item.productId}: salesperson holds only ${totalHeld} boxes (concurrent change detected)`,
            400
          );
        }

        for (const spRow of spRows) {
          if (remaining <= 0) break;
          const take = Math.min(spRow.qtyBoxes, remaining);

          // 1. Deduct from SalespersonStock
          await tx.salespersonStock.update({
            where: { id: spRow.id },
            data: { qtyBoxes: { decrement: take } },
          });

          // 2. Credit back to warehouse Inventory (same batch)
          const existingInv = await tx.inventory.findFirst({
            where: { productId: item.productId, batchId: spRow.batchId, warehouseId: warehouse!.id },
          });

          if (existingInv) {
            await tx.inventory.update({
              where: { id: existingInv.id },
              data: { qtyBoxes: { increment: take } },
            });
          } else {
            // Batch was fully consumed from warehouse; recreate the row
            await tx.inventory.create({
              data: {
                productId: item.productId,
                batchId: spRow.batchId,
                warehouseId: warehouse!.id,
                qtyBoxes: take,
              },
            });
          }

          // 3. StockAdjustment audit row (negative = leaving SP, positive = entering warehouse handled implicitly)
          await tx.stockAdjustment.create({
            data: {
              productId: item.productId,
              batchId: spRow.batchId,
              warehouseId: warehouse!.id,
              salespersonId,
              adjustQty: -take,            // negative: stock leaving SP
              reason: 'SP_RETURN',
              notes: notes ?? 'End-of-day return to warehouse',
              adjustedBy: req.user!.id,
            },
          });

          processed.push({ productId: item.productId, batchId: spRow.batchId, qty: take });
          remaining -= take;
        }
      }

      return processed;
    });

    await createAuditLog({
      entityType: 'SalespersonStock',
      entityId: salespersonId,
      action: 'SP_RETURN',
      newValues: {
        warehouseId: warehouse.id,
        itemCount: items.length,
        processedBatchLines: result.length,
        notes: notes ?? null,
      },
      userId: req.user!.id,
    });

    res.json({
      message: 'Stock returned to warehouse successfully',
      salesperson: { id: salesperson.id, name: salesperson.name, employeeCode: salesperson.employeeCode },
      warehouse: { id: warehouse.id },
      returned: result,
    });
  } catch (err) { next(err); }
};

// ─────────────────────────────────────────────
// STOCK RETURN — TWO-STEP FLOW
// ─────────────────────────────────────────────
//
// Step 1: SP submits a return request (POST /stock-returns)
//         Status: PENDING — no stock moves yet.
//
// Step 2: Storekeeper physically checks the goods, then either:
//         - Confirms (PUT /stock-returns/:id/confirm) → stock moves SP→Warehouse
//         - Rejects  (PUT /stock-returns/:id/reject)  → request closed, nothing moves
//
// ─────────────────────────────────────────────

// ── Create return request (SP) ──────────────────────────────────────────────
export const createStockReturn = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { items, notes } = req.body as {
      items?: { productId: string; requestedQty: number }[];
      notes?: string;
    };

    if (!items || !Array.isArray(items) || items.length === 0) {
      throw new AppError('items array is required and must not be empty', 400);
    }
    for (const item of items) {
      if (!item.productId) throw new AppError('Each item must have productId', 400);
      const qty = Math.round(Number(item.requestedQty));
      if (!qty || qty <= 0) throw new AppError(`requestedQty for product ${item.productId} must be a positive integer`, 400);
      item.requestedQty = qty;
    }

    const salespersonId = req.user!.id;

    // Validate SP holds enough of each product
    for (const item of items) {
      const agg = await prisma.salespersonStock.aggregate({
        where: { salespersonId, productId: item.productId, qtyBoxes: { gt: 0 } },
        _sum: { qtyBoxes: true },
      });
      const held = agg._sum?.qtyBoxes ?? 0;
      if (held < item.requestedQty) {
        const product = await prisma.product.findUnique({ where: { id: item.productId }, select: { name: true } });
        throw new AppError(
          `Cannot request return of ${item.requestedQty} boxes of "${product?.name || item.productId}" — you only hold ${held} boxes`,
          400
        );
      }
    }

    // Resolve which storekeeper/warehouse this return belongs to by tracing
    // the items being returned back to the GIN that issued them.
    // We match on exact productId+batchId pairs so we only pick up GINs that
    // actually issued these specific products — not every GIN for this SP.
    const productIds = items.map(i => i.productId);

    // Get the SP stock rows for these products to know which batchIds are live
    const spStockRows = await prisma.salespersonStock.findMany({
      where: { salespersonId, productId: { in: productIds }, qtyBoxes: { gt: 0 } },
      select: { productId: true, batchId: true },
    });

    // Build exact product+batch pairs so we don't pull in GIN items from
    // unrelated products that happen to share a batchId
    const exactPairs = spStockRows.map(r => ({ productId: r.productId, batchId: r.batchId }));

    let targetStorekeeperId: string | null = null;
    let targetWarehouseId: string | null = null;

    if (exactPairs.length > 0) {
      // Fetch GIN items matching these exact pairs, most recent GIN first
      const ginItems = await prisma.goodsIssueItem.findMany({
        where: {
          OR: exactPairs.map(p => ({ productId: p.productId, batchId: p.batchId })),
          goodsIssue: { salespersonId, status: 'APPROVED' },
        },
        include: {
          goodsIssue: {
            select: {
              date: true,
              approvedById: true,
              warehouseId: true,
              approvedBy: { select: { id: true, name: true } },
            },
          },
        },
        orderBy: { goodsIssue: { date: 'desc' } },
      });

      const bestMatch = ginItems.find(gi => gi.goodsIssue.warehouseId || gi.goodsIssue.approvedById);
      if (bestMatch) {
        const g = bestMatch.goodsIssue;
        targetWarehouseId   = g.warehouseId ?? null;
        targetStorekeeperId = g.approvedById ?? null;

        // Warehouse missing but approver known — resolve from approver's primary warehouse
        if (!targetWarehouseId && targetStorekeeperId) {
          const aw = await prisma.userWarehouse.findFirst({
            where: { userId: targetStorekeeperId },
            orderBy: [{ isPrimary: 'desc' }, { assignedAt: 'asc' }],
          });
          targetWarehouseId = aw?.warehouseId ?? null;
        }
      }
    }

    if (!targetStorekeeperId || !targetWarehouseId) {
      // Fallback: any active storekeeper with a primary warehouse assignment
      const fallbackAssignment = await prisma.userWarehouse.findFirst({
        where: {
          user: { role: 'STOREKEEPER', isActive: true },
          warehouse: { isActive: true },
          isPrimary: true,
        },
      });
      if (!fallbackAssignment) {
        throw new AppError(
          'No goods issue on record and no storekeeper found — contact your storekeeper to issue goods first',
          400
        );
      }
      targetStorekeeperId = fallbackAssignment.userId;
      targetWarehouseId   = fallbackAssignment.warehouseId;
    }

    // Check if SP already has a PENDING return for THIS storekeeper only.
    // Returns to different storekeepers are independent and must not block each other.
    const existing = await prisma.stockReturn.findFirst({
      where: { salespersonId, storekeperId: targetStorekeeperId, status: 'PENDING' },
    });
    if (existing) {
      throw new AppError(
        `You already have a pending return request (${existing.returnNumber}) for this storekeeper. Wait for it to be reviewed before submitting another.`,
        409
      );
    }

    const count = await prisma.stockReturn.count();
    const returnNumber = generateNumber('RTN', count);

    const stockReturn = await prisma.stockReturn.create({
      data: {
        returnNumber,
        salespersonId,
        spNote: notes ?? null,
        warehouseId:  targetWarehouseId,
        storekeperId: targetStorekeeperId,
        items: {
          create: items.map(item => ({
            productId: item.productId,
            requestedQty: item.requestedQty,
          })),
        },
      },
      include: {
        items: { include: { product: { select: { name: true, sku: true } } } },
      },
    });

    await createAuditLog({
      entityType: 'StockReturn',
      entityId: stockReturn.id,
      action: 'CREATE',
      newValues: { returnNumber, itemCount: items.length },
      userId: salespersonId,
    });

    res.status(201).json({ message: 'Return request submitted successfully', stockReturn });
  } catch (err) { next(err); }
};

// ── Get single stock return by id ────────────────────────────────────────────
export const getStockReturnById = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const stockReturn = await prisma.stockReturn.findUnique({
      where: { id },
      include: {
        salesperson: { select: { id: true, name: true, employeeCode: true } },
        reviewedBy:  { select: { name: true } },
        items: {
          include: {
            product: { select: { id: true, name: true, sku: true } },
          },
        },
      },
    });
    if (!stockReturn) throw new AppError('Stock return not found', 404);
    res.json(stockReturn);
  } catch (err) { next(err); }
};

// ── List return requests ─────────────────────────────────────────────────────
// SP sees only their own. Storekeeper/GM/Admin see all (filterable by status).
export const getStockReturns = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { status } = req.query as { status?: string };
    const role = req.user!.role;

    const where: Record<string, any> = {};
    if (role === 'SALES_PERSON') {
      where.salespersonId = req.user!.id;
    }
    if (role === 'STOREKEEPER') {
      where.storekeperId = req.user!.id;
    }
    if (status) {
      where.status = status;
    }

    const returns = await prisma.stockReturn.findMany({
      where,
      include: {
        salesperson: { select: { id: true, name: true, employeeCode: true } },
        reviewedBy:  { select: { id: true, name: true } },
        storekeeper: { select: { id: true, name: true } },
        warehouse:   { select: { id: true, name: true } },
        items: {
          include: {
            product: { select: { id: true, name: true, sku: true, flavor: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json(returns);
  } catch (err) { next(err); }
};

// ── GIN trace: where was this stock issued from? ─────────────────────────────
// For a salesperson's products, resolve the warehouse each batch was issued
// from: the warehouseId stamped on the GIN (exact), else the approver's
// primary warehouse (legacy GINs predating the column). Used both to
// pre-fill the per-item warehouse dropdowns in the confirm UI and as the
// default routing when the storekeeper doesn't override a line.
async function traceReturnSources(salespersonId: string, productIds: string[]) {
  const ginItems = await prisma.goodsIssueItem.findMany({
    where: {
      productId: { in: productIds },
      goodsIssue: { salespersonId, status: 'APPROVED' },
    },
    select: {
      batchId: true,
      productId: true,
      goodsIssue: { select: { date: true, approvedById: true, warehouseId: true } },
    },
    orderBy: { goodsIssue: { date: 'desc' } },
  });

  // Legacy GINs without warehouseId — resolve the approver's primary warehouse
  const approverIds = [
    ...new Set(
      ginItems
        .filter(gi => !gi.goodsIssue.warehouseId && gi.goodsIssue.approvedById)
        .map(gi => gi.goodsIssue.approvedById as string)
    ),
  ];
  const approverRows = approverIds.length > 0
    ? await prisma.userWarehouse.findMany({
        where: { userId: { in: approverIds } },
        orderBy: [{ isPrimary: 'desc' }, { assignedAt: 'asc' }],
      })
    : [];
  const approverToWarehouse = new Map<string, string>();
  for (const aw of approverRows) {
    if (!approverToWarehouse.has(aw.userId)) approverToWarehouse.set(aw.userId, aw.warehouseId);
  }

  // batchId → source warehouse (most recent GIN for that batch)
  const batchSource = new Map<string, string>();
  // productId → source warehouse (most recent GIN for that product) — used for UI suggestions
  const productSource = new Map<string, string>();
  for (const gi of ginItems) {
    const wh = gi.goodsIssue.warehouseId
      ?? (gi.goodsIssue.approvedById ? approverToWarehouse.get(gi.goodsIssue.approvedById) : undefined);
    if (!wh) continue;
    if (!batchSource.has(gi.batchId)) batchSource.set(gi.batchId, wh);
    if (!productSource.has(gi.productId)) productSource.set(gi.productId, wh);
  }
  return { batchSource, productSource };
}

// ── Per-item warehouse suggestions for the confirm dialog ────────────────────
// For each item in a PENDING return: the warehouse that stock was issued from
// (GIN trace), or the warehouse stamped on the return as a fallback. The
// frontend pre-selects these per line and lets the storekeeper override.
export const getStockReturnWarehouseSuggestions = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const stockReturn = await prisma.stockReturn.findUnique({
      where: { id },
      select: {
        salespersonId: true,
        warehouseId: true,
        items: { select: { id: true, productId: true } },
      },
    });
    if (!stockReturn) throw new AppError('Stock return request not found', 404);

    const { productSource } = stockReturn.items.length > 0
      ? await traceReturnSources(stockReturn.salespersonId, stockReturn.items.map(i => i.productId))
      : { batchSource: new Map<string, string>(), productSource: new Map<string, string>() } as Awaited<ReturnType<typeof traceReturnSources>>;

    const whIds = [...new Set([...productSource.values(), ...(stockReturn.warehouseId ? [stockReturn.warehouseId] : [])])];
    const warehouses = whIds.length > 0
      ? await prisma.warehouse.findMany({ where: { id: { in: whIds } }, select: { id: true, name: true, code: true } })
      : [];
    const whById = new Map(warehouses.map(w => [w.id, w]));

    const suggestions = stockReturn.items.map(item => {
      const traced = productSource.get(item.productId);
      return {
        stockReturnItemId: item.id,
        suggestedWarehouse: (traced ? whById.get(traced) : undefined)
          ?? (stockReturn.warehouseId ? whById.get(stockReturn.warehouseId) ?? null : null),
      };
    });
    res.json(suggestions);
  } catch (err) { next(err); }
};

// ── Confirm return (Storekeeper) ─────────────────────────────────────────────
// Storekeeper provides the actual counted qty per item, then confirms.
// Stock moves: SalespersonStock ↓, Inventory ↑ (atomic transaction).
//
// Per-item warehouse routing:
//   Each line may carry a warehouseId chosen by the storekeeper in the
//   confirm dialog (validated against their assignments). Lines without an
//   explicit choice route back to the warehouse the batch was originally
//   issued FROM (GIN trace), so a multi-warehouse storekeeper who issued
//   one salesperson's stock from several warehouses gets each batch back
//   to the right place. Fall-back chain: item selection → GIN trace →
//   body warehouseId (legacy whole-return override) → warehouse stamped on
//   the return → resolveWarehouse.
export const confirmStockReturn = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const { items, notes, warehouseId: bodyWarehouseId } = req.body as {
      items?: { stockReturnItemId: string; confirmedQty: number; warehouseId?: string }[];
      notes?: string;
      warehouseId?: string;
    };

    if (!items || !Array.isArray(items) || items.length === 0) {
      throw new AppError('items array with confirmedQty per line is required', 400);
    }
    for (const item of items) {
      const qty = Math.round(Number(item.confirmedQty));
      if (qty < 0) throw new AppError('confirmedQty cannot be negative', 400);
      item.confirmedQty = qty;
    }

    const stockReturn = await prisma.stockReturn.findUnique({
      where: { id },
      include: {
        items: { include: { product: { select: { name: true } } } },
        salesperson: { select: { id: true, name: true } },
      },
    });
    if (!stockReturn) throw new AppError('Stock return request not found', 404);
    if (stockReturn.status !== 'PENDING') {
      throw new AppError(`This return has already been ${stockReturn.status.toLowerCase()}`, 400);
    }

    // Ownership guard: storekeeper can only confirm returns assigned to them
    if (req.user!.role === 'STOREKEEPER' && stockReturn.storekeperId && stockReturn.storekeperId !== req.user!.id) {
      throw new AppError('This return is assigned to a different storekeeper', 403);
    }

    // If the storekeeper explicitly selected a warehouse (whole return or per
    // line), validate they are assigned to it
    if (req.user!.role === 'STOREKEEPER') {
      const providedWarehouseIds = [
        ...(bodyWarehouseId ? [bodyWarehouseId] : []),
        ...items.map(i => i.warehouseId).filter((w): w is string => !!w),
      ];
      if (providedWarehouseIds.length > 0) {
        const assignedRows = await prisma.userWarehouse.findMany({
          where: { userId: req.user!.id },
          select: { warehouseId: true },
        });
        const assignedSet = new Set(assignedRows.map(r => r.warehouseId));
        for (const wid of providedWarehouseIds) {
          if (!assignedSet.has(wid)) {
            throw new AppError('You are not assigned to one of the selected warehouses.', 403);
          }
        }
      }
    }

    // Build a map of item overrides
    const confirmedMap = new Map(items.map(i => [i.stockReturnItemId, i.confirmedQty]));

    // Validate all item IDs belong to this return
    for (const [itemId] of confirmedMap) {
      if (!stockReturn.items.find(i => i.id === itemId)) {
        throw new AppError(`Item ${itemId} does not belong to this return request`, 400);
      }
    }

    // ── Build batchId → source warehouseId map (GIN trace) ──────────────────────
    const productIds = stockReturn.items.map(i => i.productId);
    const { batchSource } = await traceReturnSources(stockReturn.salespersonId, productIds);

    // Per-item warehouse selections (line-level override from the confirm dialog)
    const itemWarehouseMap = new Map<string, string>();
    for (const item of items) {
      if (item.warehouseId) itemWarehouseMap.set(item.stockReturnItemId, item.warehouseId);
    }

    // ── Destination warehouses ────────────────────────────────────────────────
    // Per line: the storekeeper's explicit choice wins; else the batch's GIN
    // trace; else the whole-return body warehouseId; else the warehouse
    // stamped on the return / resolveWarehouse.
    let explicitWarehouse: { id: string } | null = null;
    if (bodyWarehouseId) {
      explicitWarehouse = await prisma.warehouse.findUnique({
        where: { id: bodyWarehouseId },
        select: { id: true },
      });
      if (!explicitWarehouse) throw new AppError('Selected warehouse not found', 404);
    }
    for (const wid of new Set(itemWarehouseMap.values())) {
      const wh = await prisma.warehouse.findUnique({ where: { id: wid }, select: { id: true } });
      if (!wh) throw new AppError(`Selected warehouse ${wid} not found`, 404);
    }

    const fallbackWarehouse = stockReturn.warehouseId
      ? await prisma.warehouse.findUnique({ where: { id: stockReturn.warehouseId } })
      : await resolveWarehouse(req);
    if (!fallbackWarehouse) throw new AppError('No warehouse configured', 500);

    await prisma.$transaction(async (tx) => {
      for (const returnItem of stockReturn.items) {
        const confirmedQty = confirmedMap.get(returnItem.id) ?? returnItem.requestedQty;
        if (confirmedQty === 0) continue; // storekeeper accepted nothing for this line

        let remaining = confirmedQty;

        // FEFO: deduct from SP stock oldest-expiry first
        const spRows = await tx.salespersonStock.findMany({
          where: {
            salespersonId: stockReturn.salespersonId,
            productId: returnItem.productId,
            qtyBoxes: { gt: 0 },
          },
          include: { batch: { select: { expiryDate: true } } },
          orderBy: { batch: { expiryDate: 'asc' } },
        });

        const totalHeld = spRows.reduce((s, r) => s + r.qtyBoxes, 0);
        if (totalHeld < confirmedQty) {
          throw new AppError(
            `Cannot confirm return of ${confirmedQty} boxes of "${returnItem.product.name}" — salesperson now holds only ${totalHeld} boxes`,
            400
          );
        }

        for (const spRow of spRows) {
          if (remaining <= 0) break;
          const take = Math.min(spRow.qtyBoxes, remaining);

          // Destination: this line's explicit choice wins; else the batch's
          // source warehouse (from its GIN); else the body/whole-return
          // fallbacks
          const destinationWarehouseId = itemWarehouseMap.get(returnItem.id)
            ?? batchSource.get(spRow.batchId)
            ?? explicitWarehouse?.id
            ?? fallbackWarehouse.id;

          await tx.salespersonStock.update({
            where: { id: spRow.id },
            data: { qtyBoxes: { decrement: take } },
          });

          const existingInv = await tx.inventory.findFirst({
            where: { productId: returnItem.productId, batchId: spRow.batchId, warehouseId: destinationWarehouseId },
          });
          if (existingInv) {
            await tx.inventory.update({
              where: { id: existingInv.id },
              data: { qtyBoxes: { increment: take } },
            });
          } else {
            await tx.inventory.create({
              data: {
                productId: returnItem.productId,
                batchId: spRow.batchId,
                warehouseId: destinationWarehouseId,
                qtyBoxes: take,
              },
            });
          }

          await tx.stockAdjustment.create({
            data: {
              productId: returnItem.productId,
              batchId: spRow.batchId,
              warehouseId: destinationWarehouseId,
              salespersonId: stockReturn.salespersonId,
              adjustQty: -take,
              reason: 'SP_RETURN',
              notes: itemWarehouseMap.has(returnItem.id)
                ? `Return ${stockReturn.returnNumber} confirmed — routed to warehouse chosen per line by storekeeper`
                : `Return ${stockReturn.returnNumber} confirmed — batch routed back to source warehouse`,
              adjustedBy: req.user!.id,
            },
          });

          remaining -= take;
        }

        // Update the item's confirmedQty
        await tx.stockReturnItem.update({
          where: { id: returnItem.id },
          data: { confirmedQty },
        });
      }

      // Mark return as CONFIRMED (and record where the stock actually went
      // when the storekeeper explicitly chose a warehouse)
      await tx.stockReturn.update({
        where: { id },
        data: {
          status: 'CONFIRMED',
          reviewedById: req.user!.id,
          reviewedAt: new Date(),
          storekeeperNote: notes ?? null,
          ...(explicitWarehouse ? { warehouseId: explicitWarehouse.id } : {}),
        },
      });
    });

    await createAuditLog({
      entityType: 'StockReturn',
      entityId: id,
      action: 'CONFIRM',
      newValues: { confirmedBy: req.user!.id, notes: notes ?? null },
      userId: req.user!.id,
    });

    res.json({ message: 'Return confirmed and stock moved to warehouse successfully' });
  } catch (err) { next(err); }
};

// ── Reject return (Storekeeper) ──────────────────────────────────────────────
export const rejectStockReturn = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const { notes } = req.body as { notes?: string };

    const stockReturn = await prisma.stockReturn.findUnique({ where: { id } });
    if (!stockReturn) throw new AppError('Stock return request not found', 404);
    if (stockReturn.status !== 'PENDING') {
      throw new AppError(`This return has already been ${stockReturn.status.toLowerCase()}`, 400);
    }

    // Ownership guard: storekeeper can only reject returns assigned to them
    if (req.user!.role === 'STOREKEEPER' && stockReturn.storekeperId && stockReturn.storekeperId !== req.user!.id) {
      throw new AppError('This return is assigned to a different storekeeper', 403);
    }
    await prisma.stockReturn.update({
      where: { id },
      data: {
        status: 'REJECTED',
        reviewedById: req.user!.id,
        reviewedAt: new Date(),
        storekeeperNote: notes ?? null,
      },
    });

    await createAuditLog({
      entityType: 'StockReturn',
      entityId: id,
      action: 'REJECT',
      newValues: { rejectedBy: req.user!.id, notes: notes ?? null },
      userId: req.user!.id,
    });

    res.json({ message: 'Return request rejected' });
  } catch (err) { next(err); }
};
