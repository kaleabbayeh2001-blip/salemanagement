import { Response, NextFunction } from 'express';
import { FailureReason, PriceTier } from '@prisma/client';
import { prisma } from '../../config/database';
import { AppError } from '../../middleware/errorHandler';
import { AuthRequest } from '../../middleware/auth.middleware';
import { createAuditLog, getLocalDayRange } from '../../utils/auditHelper';
import { resolvePriceByTier, outletTypeToPriceTier } from '../../utils/pricingHelper';

// Round to 2 decimals to avoid float drift when recomputing money totals.
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export const getDeliveries = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { status, date, dateFrom, dateTo, salespersonId, page = '1', limit = '20' } = req.query;
    const skip = (parseInt(page as string) - 1) * parseInt(limit as string);

    const where: any = {};
    if (req.user!.role === 'SALES_PERSON') where.salespersonId = req.user!.id;
    if (status) where.status = status;
    if (salespersonId) where.salespersonId = salespersonId;

    // Single-day shorthand: ?date=YYYY-MM-DD
    if (date) {
      const d = new Date(date as string);
      const dayStart = new Date(d.setHours(0, 0, 0, 0));
      const dayEnd   = new Date(d.setHours(23, 59, 59, 999));
      where.OR = [
        { scheduledDate: { gte: dayStart, lte: dayEnd } },
        { deliveredAt:   { gte: dayStart, lte: dayEnd } },
      ];
    }

    // Date range: ?dateFrom=YYYY-MM-DD&dateTo=YYYY-MM-DD
    if (!date && (dateFrom || dateTo)) {
      const rangeFilter: any = {};
      if (dateFrom) { const f = new Date(dateFrom as string); f.setHours(0,0,0,0);       rangeFilter.gte = f; }
      if (dateTo)   { const t = new Date(dateTo   as string); t.setHours(23,59,59,999);  rangeFilter.lte = t; }
      where.OR = [
        { scheduledDate: rangeFilter },
        { deliveredAt:   rangeFilter },
      ];
    }

    const [deliveries, total] = await Promise.all([
      prisma.delivery.findMany({
        where,
        skip,
        take: parseInt(limit as string),
        orderBy: { scheduledDate: 'desc' },
        include: {
          order: {
            include: {
              outlet: { select: { outletCode: true, name: true, phone: true, address: true, outletType: true } },
              orderBooker: { select: { name: true } },
              items: { include: { product: { select: { sku: true, name: true, flavor: true } } } },
            },
          },
          salesperson: { select: { name: true, employeeCode: true } },
        },
      }),
      prisma.delivery.count({ where }),
    ]);

    res.json({ data: deliveries, total, page: parseInt(page as string), limit: parseInt(limit as string) });
  } catch (err) {
    next(err);
  }
};

export const getTodayDeliveries = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    // Optional filters: date (ISO string), status, salespersonId (admin/GM only)
    const { date, status, salespersonId } = req.query;

    // Resolve the target date — default to today
    const targetDate = date ? new Date(date as string) : new Date();
    const dayStart = new Date(targetDate);
    dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(targetDate);
    dayEnd.setHours(23, 59, 59, 999);

    const where: any = {
      OR: [
        { scheduledDate: { gte: dayStart, lte: dayEnd } },
        { deliveredAt:   { gte: dayStart, lte: dayEnd } },
      ],
    };

    // Sales persons may only see their own deliveries
    if (req.user!.role === 'SALES_PERSON') {
      where.salespersonId = req.user!.id;
    } else if (salespersonId) {
      // Admin / GM can filter by a specific salesperson
      where.salespersonId = salespersonId as string;
    }

    if (status) where.status = status as string;

    const deliveries = await prisma.delivery.findMany({
      where,
      include: {
        order: {
          include: {
            outlet: { select: { outletCode: true, name: true, phone: true, address: true, gpsLat: true, gpsLng: true, outletType: true } },
            orderBooker: { select: { name: true, employeeCode: true } },
            items: { include: { product: { include: { skuConfig: true } } } },
          },
        },
        salesperson: { select: { name: true, employeeCode: true } },
        items: true,
      },
      orderBy: { scheduledDate: 'asc' },
    });

    res.json(deliveries);
  } catch (err) {
    next(err);
  }
};

export const getFailedDeliveries = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { followUpStatus, retryAttempts, page = '1', limit = '20' } = req.query;
    const skip = (parseInt(page as string) - 1) * parseInt(limit as string);

    const where: any = { status: 'FAILED' };
    if (req.user!.role === 'ORDER_BOOKER') where.order = { orderBookerId: req.user!.id };
    if (followUpStatus) where.followUpStatus = followUpStatus;
    if (retryAttempts) where.retryAttempts = { gte: parseInt(retryAttempts as string) };

    const [deliveries, total] = await Promise.all([
      prisma.delivery.findMany({
        where,
        skip,
        take: parseInt(limit as string),
        include: {
          order: {
            include: {
              outlet: { select: { outletCode: true, name: true, phone: true, address: true } },
              orderBooker: { select: { name: true } },
              items: { include: { product: { select: { sku: true, name: true } } } },
            },
          },
          salesperson: { select: { name: true } },
        },
        orderBy: { scheduledDate: 'desc' },
      }),
      prisma.delivery.count({ where }),
    ]);

    res.json({ data: deliveries, total, page: parseInt(page as string), limit: parseInt(limit as string) });
  } catch (err) {
    next(err);
  }
};

export const getDeliveryById = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const delivery = await prisma.delivery.findUnique({
      where: { id: req.params.id },
      include: {
        order: {
          include: {
            outlet: true,
            orderBooker: { select: { name: true, employeeCode: true } },
            items: { include: { product: { include: { skuConfig: true } } } },
            statusLogs: { include: { user: { select: { name: true, role: true } } } },
          },
        },
        salesperson: { select: { name: true, employeeCode: true } },
        items: { include: { orderItem: true } },
      },
    });

    if (!delivery) throw new AppError('Delivery not found', 404);
    res.json(delivery);
  } catch (err) {
    next(err);
  }
};

// ─────────────────────────────────────────────
// REAL-TIME STOCK CHECK
// Called by Salesperson when they open a delivery to confirm before starting.
// Returns per-item availability from SalespersonStock.
// If any item is OUT OF STOCK the frontend should block confirmation.
// ─────────────────────────────────────────────
export const checkDeliveryStock = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;

    const delivery = await prisma.delivery.findUnique({
      where: { id },
      include: {
        order: {
          include: {
            items: {
              include: {
                product: {
                  include: {
                    skuConfig: { select: { uom: true } },
                    brand: { select: { name: true } },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!delivery) throw new AppError('Delivery not found', 404);

    // If the delivery has no salesperson yet, it cannot be checked
    if (!delivery.salespersonId) {
      throw new AppError('This delivery has not been assigned to a salesperson yet', 400);
    }

    // SP may only check their own delivery
    if (req.user!.role === 'SALES_PERSON' && delivery.salespersonId !== req.user!.id) {
      throw new AppError('You can only check stock for your own deliveries', 403);
    }

    // For each order item, look up salesperson's available stock
    const assignedSpId = delivery.salespersonId as string; // narrowed: null already thrown above
    const stockCheck = await Promise.all(
      delivery.order.items.map(async (orderItem) => {
        // Sum all batches for this product held by the salesperson
        const spStockAgg = await prisma.salespersonStock.aggregate({
          where: {
            salespersonId: assignedSpId,
            productId: orderItem.productId,
            qtyBoxes: { gt: 0 },
          },
          _sum: { qtyBoxes: true },
        });

        const availableBoxes = (spStockAgg._sum?.qtyBoxes) ?? 0;
        const requiredBoxes = orderItem.qtyBoxes;
        const isAvailable = availableBoxes >= requiredBoxes;

        return {
          orderItemId: orderItem.id,
          productId: orderItem.productId,
          productSku: orderItem.product.sku,
          productName: orderItem.product.name,
          flavor: orderItem.product.flavor,
          brand: orderItem.product.brand.name,
          uom: orderItem.product.skuConfig?.uom ?? 'Box',
          unitPrice: orderItem.unitPrice,
          requiredBoxes,
          availableBoxes,
          shortfallBoxes: Math.max(0, requiredBoxes - availableBoxes),
          isAvailable,
          stockStatus: availableBoxes === 0
            ? 'OUT_OF_STOCK'
            : !isAvailable
            ? 'INSUFFICIENT'
            : 'AVAILABLE',
        };
      })
    );

    const allAvailable = stockCheck.every(item => item.isAvailable);
    const outOfStockItems = stockCheck.filter(item => item.stockStatus === 'OUT_OF_STOCK');
    const insufficientItems = stockCheck.filter(item => item.stockStatus === 'INSUFFICIENT');

    res.json({
      deliveryId: id,
      salespersonId: delivery.salespersonId,
      canProceed: allAvailable,
      summary: {
        totalItems: stockCheck.length,
        availableItems: stockCheck.filter(i => i.isAvailable).length,
        outOfStockItems: outOfStockItems.length,
        insufficientItems: insufficientItems.length,
      },
      items: stockCheck,
    });
  } catch (err) {
    next(err);
  }
};

export const assignDelivery = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { orderId, salespersonId, scheduledDate } = req.body;

    const order = await prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new AppError('Order not found', 404);
    if (!['APPROVED', 'READY_FOR_DELIVERY'].includes(order.status)) {
      throw new AppError('Order must be Approved or Ready for Delivery to assign', 400);
    }

    const delivery = await prisma.delivery.upsert({
      where: { orderId },
      create: { orderId, salespersonId, scheduledDate: new Date(scheduledDate), status: 'PENDING' },
      update: { salespersonId, scheduledDate: new Date(scheduledDate) },
    });

    res.json(delivery);
  } catch (err) {
    next(err);
  }
};

// ─────────────────────────────────────────────
// CONFIRM DELIVERY
//
// Each item in the request body may contain:
//   orderItemId     — links to the original order item
//   deliveredBoxes  — final quantity the SP actually handed to the outlet
//   adjustedBoxes   — (optional) how many boxes were removed from the order (partial)
//   adjustmentReason— required when adjustedBoxes > 0
//   additionalBoxes — (optional) extra boxes the customer requested beyond the order
//
// Stock validation:
//   - Adjusted (partial): only deliveredBoxes deducted from SalespersonStock
//   - Additional:         salesperson stock must cover originalBoxes + additionalBoxes
//                         the additional qty is validated in real time before accepting
// ─────────────────────────────────────────────
export const confirmDelivery = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const { items, notes } = req.body;

    const delivery = await prisma.delivery.findUnique({
      where: { id },
      include: {
        order: {
          include: {
            outlet: { select: { id: true, status: true, outletCode: true, name: true } },
            items: true,
            orderBooker: { select: { id: true, role: true } },
          },
        },
      },
    });

    if (!delivery) throw new AppError('Delivery not found', 404);
    // Block confirmation if no salesperson has been assigned yet
    if (!delivery.salespersonId) {
      throw new AppError('This delivery has not been assigned to a salesperson yet. Ask your manager to assign it first.', 400);
    }
    if (delivery.salespersonId !== req.user!.id && req.user!.role !== 'SYSTEM_ADMIN') {
      throw new AppError('You can only confirm your own deliveries', 403);
    }
    // Auto-activate outlets that are NEW when confirming an order-booker delivery.
    // Outlets created via the order-booker flow start as NEW and get promoted to ACTIVE
    // on first successful delivery (same as the SP auto-delivery path in createOrder).
    if (delivery.order.outlet.status === 'INACTIVE' || delivery.order.outlet.status === 'SUSPENDED') {
      throw new AppError(
        `Outlet '${delivery.order.outlet.name}' is ${delivery.order.outlet.status} and cannot receive deliveries. Contact your manager.`,
        400
      );
    }

    // ── Input validation (non-stock) — runs outside transaction ──────────────────
    // Validate adjustment reasons and quantity limits before entering the transaction.
    // Stock availability is validated INSIDE the transaction (see below) to prevent
    // the race condition where two concurrent confirmations both pass a pre-tx check
    // and both deduct, pushing stock negative.
    if (items?.length) {
      for (const item of items) {
        const orderItem = delivery.order.items.find(oi => oi.id === item.orderItemId);
        if (!orderItem) continue;

        const originalBoxes = orderItem.qtyBoxes;
        const adjustedBoxes = item.adjustedBoxes ?? 0;

        // Fetch product name for readable error messages
        const productForError = await prisma.product.findUnique({
          where: { id: orderItem.productId },
          select: { name: true },
        });
        const productLabel = productForError?.name ?? orderItem.productId;

        // Require reason when reducing quantity
        if (adjustedBoxes > 0 && !item.adjustmentReason?.trim()) {
          throw new AppError(
            `Adjustment reason is required for "${productLabel}" (quantity was reduced)`,
            400
          );
        }
        // Adjusted boxes cannot exceed the original order quantity
        if (adjustedBoxes > originalBoxes) {
          throw new AppError(
            `Cannot reduce more than ordered for "${productLabel}" (max ${originalBoxes} boxes)`,
            400
          );
        }
      }
    }

    // ── Determine delivery status ──────────────────────────────────────────────────
    const isOrderCreatedBySalesperson = delivery.order.orderBooker?.id === delivery.salespersonId;
    const isOrderCreatedByOrderBooker = delivery.order.orderBooker?.role === 'ORDER_BOOKER';

    const isPartial = items?.some((item: any) => {
      const orderItem = delivery.order.items.find(oi => oi.id === item.orderItemId);
      if (!orderItem) return false;
      const adjustedBoxes = item.adjustedBoxes ?? 0;
      const additionalBoxes = item.additionalBoxes ?? 0;
      const finalDelivered = orderItem.qtyBoxes - adjustedBoxes + additionalBoxes;
      return finalDelivered < orderItem.qtyBoxes; // less than original = partial
    });

    let newDeliveryStatus: string;
    let newOrderStatus: string;

    if (isOrderCreatedBySalesperson && !isOrderCreatedByOrderBooker) {
      newDeliveryStatus = 'DELIVERED';
      newOrderStatus = 'DELIVERED';
    } else {
      newDeliveryStatus = isPartial ? 'PARTIALLY_DELIVERED' : 'DELIVERED';
      newOrderStatus = isPartial ? 'PARTIALLY_DELIVERED' : 'DELIVERED';
    }

    // ── Calculate cash amount for auto-cash record ─────────────────────────────────
    // Always recalculate from actual delivered quantities when item-level data is
    // provided. This covers three cases correctly:
    //   1. Partial delivery  (adjustedBoxes > 0) — cashAmount < order.totalValue
    //   2. Exact delivery    (no adjustments)    — cashAmount = order.totalValue
    //   3. Over-delivery     (additionalBoxes > 0) — cashAmount > order.totalValue
    // Using orderItem.unitPrice directly avoids floating-point drift from
    // totalPrice / qtyBoxes division.
    let cashAmount = delivery.order.totalValue;
    if (items?.length) {
      cashAmount = items.reduce((sum: number, item: any) => {
        const orderItem = delivery.order.items.find(oi => oi.id === item.orderItemId);
        if (!orderItem) return sum;
        const adjustedBoxes = item.adjustedBoxes ?? 0;
        const additionalBoxes = item.additionalBoxes ?? 0;
        const finalDelivered = orderItem.qtyBoxes - adjustedBoxes + additionalBoxes;
        return sum + finalDelivered * orderItem.unitPrice;
      }, 0);
    }

    // Detect if any item has additional boxes (over-delivery flag)
    const hasAdditionalBoxes = items?.some((item: any) => (item.additionalBoxes ?? 0) > 0) ?? false;

    // ── Transaction ────────────────────────────────────────────────────────────────
    await prisma.$transaction(async (tx) => {
      // 1. Upsert delivery items with full tracking fields and deduct salesperson stock
      const alertsToCreate: { productId: string; currentBoxes: number; minimumBoxes: number }[] = [];

      if (items?.length) {
        for (const item of items) {
          const orderItem = delivery.order.items.find(oi => oi.id === item.orderItemId);
          if (!orderItem) continue;

          const originalBoxes = orderItem.qtyBoxes;
          const adjustedBoxes = item.adjustedBoxes ?? 0;
          const additionalBoxes = item.additionalBoxes ?? 0;
          const deliveredBoxes = originalBoxes - adjustedBoxes + additionalBoxes;
          const variance = originalBoxes - deliveredBoxes; // positive = under-delivered

          // ── Stock validation INSIDE transaction (Fix A) ───────────────────
          // Checking stock inside the transaction prevents the race condition where
          // two concurrent confirmDelivery calls both pass a pre-transaction check
          // and both deduct, pushing SP stock negative.
          const intendedDelivery = originalBoxes - adjustedBoxes + additionalBoxes;
          const spStockAgg = await tx.salespersonStock.aggregate({
            where: {
              salespersonId: req.user!.id,
              productId: orderItem.productId,
              qtyBoxes: { gt: 0 },
            },
            _sum: { qtyBoxes: true },
          });
          const availableBoxes = spStockAgg._sum.qtyBoxes ?? 0;

          if (availableBoxes < intendedDelivery) {
            const productForError = await tx.product.findUnique({
              where: { id: orderItem.productId },
              select: { name: true },
            });
            const productLabel = productForError?.name ?? orderItem.productId;
            throw new AppError(
              availableBoxes === 0
                ? `OUT OF STOCK: ${productLabel} — no stock available. Replenish before confirming delivery.`
                : `INSUFFICIENT STOCK: ${productLabel} — need ${intendedDelivery} boxes, have ${availableBoxes}. Replenish before confirming delivery.`,
              400
            );
          }
          // ─────────────────────────────────────────────────────────────────────

          // Deduct deliveredBoxes from SalespersonStock (FEFO)
          // Track which batch was primarily deducted for reconciliation accuracy.
          let primaryBatchId: string | null = null;

          if (deliveredBoxes > 0) {
            const spStockRows = await tx.salespersonStock.findMany({
              where: {
                salespersonId: req.user!.id,
                productId: orderItem.productId,
                qtyBoxes: { gt: 0 },
              },
              include: { batch: { select: { expiryDate: true } } },
              orderBy: { batch: { expiryDate: 'asc' } },
            });

            let remaining = deliveredBoxes;
            let maxDeducted = 0;

            for (const spRow of spStockRows) {
              if (remaining <= 0) break;
              const deduct = Math.min(spRow.qtyBoxes, remaining);
              await tx.salespersonStock.update({
                where: { id: spRow.id },
                data: { qtyBoxes: { decrement: deduct } },
              });
              // Record the batch from which the most boxes were deducted
              if (deduct > maxDeducted) {
                maxDeducted = deduct;
                primaryBatchId = spRow.batchId;
              }
              remaining -= deduct;
            }

            // Post-loop guard (Fix A+B): if remaining > 0 after exhausting all rows,
            // the aggregate check above passed but stock was insufficient by the time
            // we got here (concurrent transaction deducted between the check and now).
            // Throw to roll back the entire transaction — no partial deduction escapes.
            if (remaining > 0) {
              const productForError = await tx.product.findUnique({
                where: { id: orderItem.productId },
                select: { name: true },
              });
              throw new AppError(
                `Stock was insufficient for "${productForError?.name ?? orderItem.productId}" after concurrent update. Please try again.`,
                409
              );
            }
          }

          // Now upsert DeliveryItem including the primary batchId
          await tx.deliveryItem.upsert({
            where: { id: item.id || 'none' },
            create: {
              deliveryId: id,
              orderItemId: item.orderItemId,
              originalBoxes,
              adjustedBoxes,
              additionalBoxes,
              deliveredBoxes,
              variance,
              adjustmentReason: item.adjustmentReason ?? null,
              batchId: primaryBatchId,
            },
            update: {
              originalBoxes,
              adjustedBoxes,
              additionalBoxes,
              deliveredBoxes,
              variance,
              adjustmentReason: item.adjustmentReason ?? null,
              batchId: primaryBatchId,
            },
          });

          // Check if total remaining stock falls below minimum threshold
          const totalRemaining = await tx.salespersonStock.aggregate({
            where: { salespersonId: req.user!.id, productId: orderItem.productId },
            _sum: { qtyBoxes: true },
          });
          const currentTotal = totalRemaining._sum.qtyBoxes ?? 0;

          const skuConfig = await tx.skuConfig.findUnique({
            where: { productId: orderItem.productId },
            select: { minimumBoxes: true },
          });
          const minBoxes = skuConfig?.minimumBoxes ?? 0;

          if (minBoxes > 0 && currentTotal <= minBoxes) {
            const existingAlert = await tx.stockAlert.findFirst({
              where: {
                salespersonId: req.user!.id,
                productId: orderItem.productId,
                isResolved: false,
              },
            });
            if (!existingAlert) {
              alertsToCreate.push({ productId: orderItem.productId, currentBoxes: currentTotal, minimumBoxes: minBoxes });
            }
          }
        }

        // Bulk-create triggered alerts
        for (const alert of alertsToCreate) {
          await tx.stockAlert.create({
            data: {
              salespersonId: req.user!.id,
              productId: alert.productId,
              currentBoxes: alert.currentBoxes,
              minimumBoxes: alert.minimumBoxes,
            },
          });
        }
      }

      // 2. Update delivery and order statuses
      await tx.delivery.update({
        where: { id },
        data: {
          status: newDeliveryStatus as any,
          deliveredAt: new Date(),
          hasAdditionalBoxes,   // flag over-deliveries for reporting
        },
      });

      await tx.order.update({
        where: { id: delivery.orderId },
        data: { status: newOrderStatus as any },
      });

      await tx.orderStatusLog.create({
        data: {
          orderId: delivery.orderId,
          fromStatus: delivery.order.status as any,
          toStatus: newOrderStatus as any,
          userId: req.user!.id,
          notes: isOrderCreatedBySalesperson && !isOrderCreatedByOrderBooker
            ? 'Auto-delivered: Sales Person created and delivered same-day'
            : notes || 'Delivery confirmed by Sales Person',
        },
      });

      await tx.outlet.update({
        where: { id: delivery.order.outletId },
        data: {
          lastDeliveryDate: new Date(),
          // Promote NEW outlets to ACTIVE on first successful delivery
          ...(delivery.order.outlet.status === 'NEW' ? { status: 'ACTIVE' } : {}),
        },
      });

      // 3. Record a productive OutletVisit so today's KPI productivity count increases.
      //    Only create one per outlet per salesperson per day to avoid duplicate counts.
      //
      //    When the order was booked by a separate ORDER_BOOKER, the delivering sales
      //    person does NOT get a productive-visit credit here — the sale was generated by
      //    the order booker, so only the order booker's "Productive Outlets" KPI should
      //    increase (handled in step 3b below). The salesperson is credited as productive
      //    only for their OWN sales (van sales / orders they booked themselves).
      const { dayStart: visitDayStart, dayEnd: visitDayEnd } = getLocalDayRange();

      if (!isOrderCreatedByOrderBooker) {
        // Deduplicate: one visit per outlet per SP per day. Upgrade an existing
        // (non-productive) visit to productive instead of inserting a second row,
        // so "Outlets Visited" doesn't count the same outlet twice.
        const existingVisit = await tx.outletVisit.findFirst({
          where: {
            outletId: delivery.order.outletId,
            userId: req.user!.id,
            visitDate: { gte: visitDayStart, lte: visitDayEnd },
          },
        });

        if (!existingVisit) {
          await tx.outletVisit.create({
            data: {
              outletId: delivery.order.outletId,
              userId: req.user!.id,
              isProductive: true,
              notes: `Auto-recorded: delivery ${id} confirmed`,
            },
          });
        } else if (!existingVisit.isProductive) {
          await tx.outletVisit.update({
            where: { id: existingVisit.id },
            data: {
              isProductive: true,
              notes: `Auto-updated: delivery ${id} confirmed`,
            },
          });
        }
      }

      // 3b. Mark the Order Booker's existing visit as productive when the salesperson delivers.
      //     The OB already has a non-productive OutletVisit created when they placed the order.
      //     Upgrading that record (instead of adding a new one) keeps the Outlet Visited count
      //     accurate — totalVisits counts all visit records, so a second record would inflate it.
      //     Only applies when the order booker is a different person from the salesperson.
      const orderBookerId = delivery.order.orderBookerId;
      if (orderBookerId && orderBookerId !== req.user!.id) {
        const existingObVisit = await tx.outletVisit.findFirst({
          where: {
            outletId: delivery.order.outletId,
            userId: orderBookerId,
            visitDate: { gte: visitDayStart, lte: visitDayEnd },
          },
        });

        if (existingObVisit) {
          // Upgrade the existing visit to productive (whether it was already or not)
          if (!existingObVisit.isProductive) {
            await tx.outletVisit.update({
              where: { id: existingObVisit.id },
              data: {
                isProductive: true,
                notes: `Auto-updated: order booker's order delivered (delivery ${id})`,
              },
            });
          }
        } else {
          // No prior visit exists — create a productive one directly
          await tx.outletVisit.create({
            data: {
              outletId: delivery.order.outletId,
              userId: orderBookerId,
              isProductive: true,
              notes: `Auto-recorded: order booker's order delivered (delivery ${id})`,
            },
          });
        }
      }

      // 4. Auto-update daily cash record
      const { dayStart, dayEnd } = getLocalDayRange();

      // Prefer an unreconciled record with no deposit yet so we don't corrupt a
      // record that the salesperson has already partially deposited.
      const existingCash = await tx.cashRecord.findFirst({
        where: {
          salespersonId: req.user!.id,
          recordDate: { gte: dayStart, lte: dayEnd },
          reconciledAt: null,
          cashDeposited: { lte: 0.01 }, // float-safe: treat tiny drift values as zero
        },
        orderBy: { recordDate: 'asc' },
      });

      if (existingCash) {
        // Atomic increment — prevents lost-update race when two deliveries are
        // confirmed concurrently. The DB handles the addition in a single operation
        // so no two transactions can overwrite each other's value.
        await tx.cashRecord.update({
          where: { id: existingCash.id },
          data: {
            cashCollected: { increment: cashAmount },
            variance:      { increment: cashAmount },
          },
        });
      } else {
        await tx.cashRecord.create({
          data: {
            salespersonId: req.user!.id,
            cashCollected: cashAmount,
            cashDeposited: 0,
            variance: cashAmount,
            notes: 'Auto-created from delivery confirmations',
          },
        });
      }
    });

    await createAuditLog({
      entityType: 'Delivery',
      entityId: id,
      action: 'CONFIRM',
      newValues: { status: newDeliveryStatus, stockDeducted: true },
      userId: req.user!.id,
    });

    res.json({
      message: 'Delivery confirmed successfully',
      status: newDeliveryStatus,
      stockDeducted: true,
    });
  } catch (err) {
    next(err);
  }
};

export const failDelivery = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const { failureReason, failureNotes } = req.body;

    if (!failureReason) throw new AppError('Failure reason is required', 400);

    const delivery = await prisma.delivery.findUnique({
      where: { id },
      include: { order: true },
    });
    if (!delivery) throw new AppError('Delivery not found', 404);

    await prisma.$transaction(async (tx) => {
      const newRetryAttempts = delivery.retryAttempts + 1;
      await tx.delivery.update({
        where: { id },
        data: {
          status: 'FAILED',
          failureReason: failureReason as FailureReason,
          failureNotes,
          followUpStatus: 'PENDING',
          retryAttempts: newRetryAttempts,
        },
      });
      await tx.order.update({ where: { id: delivery.orderId }, data: { status: 'FAILED' } });
      await tx.orderStatusLog.create({
        data: {
          orderId: delivery.orderId,
          fromStatus: delivery.order.status as any,
          toStatus: 'FAILED',
          userId: req.user!.id,
          notes: `Failed (Attempt #${newRetryAttempts}): ${failureReason}. ${failureNotes || ''} - Marked for follow-up.`,
        },
      });
    });

    await createAuditLog({
      entityType: 'Delivery',
      entityId: id,
      action: 'FAIL',
      newValues: { failureReason, failureNotes, followUpStatus: 'PENDING', retryAttempts: delivery.retryAttempts + 1 },
      userId: req.user!.id,
    });

    res.json({
      message: 'Delivery marked as failed and flagged for follow-up',
      retryAttempts: delivery.retryAttempts + 1,
      followUpStatus: 'PENDING',
    });
  } catch (err) {
    next(err);
  }
};

export const followUpDelivery = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const { followUpNotes, followUpStatus } = req.body;

    const delivery = await prisma.delivery.findUnique({ where: { id }, include: { order: true } });
    if (!delivery) throw new AppError('Delivery not found', 404);

    const validFollowUpStatuses = ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'ABANDONED'];
    if (followUpStatus && !validFollowUpStatuses.includes(followUpStatus)) {
      throw new AppError(`Invalid follow-up status. Must be one of: ${validFollowUpStatuses.join(', ')}`, 400);
    }

    const updateData: any = { followUpNotes, followedUpAt: new Date(), followedUpById: req.user!.id };

    if (followUpStatus === 'COMPLETED') {
      updateData.followUpStatus = 'COMPLETED';
      await prisma.order.update({ where: { id: delivery.orderId }, data: { status: 'READY_FOR_DELIVERY' } });
      await prisma.orderStatusLog.create({
        data: {
          orderId: delivery.orderId,
          fromStatus: 'FAILED',
          toStatus: 'READY_FOR_DELIVERY',
          userId: req.user!.id,
          notes: `Follow-up completed, delivery ready for retry. ${followUpNotes || ''}`,
        },
      });
    } else if (followUpStatus) {
      updateData.followUpStatus = followUpStatus;
    }

    await prisma.delivery.update({ where: { id }, data: updateData });

    await createAuditLog({
      entityType: 'Delivery',
      entityId: id,
      action: 'FOLLOW_UP',
      newValues: { followUpNotes, followUpStatus: followUpStatus || 'UPDATED', followedUpAt: new Date() },
      userId: req.user!.id,
    });

    res.json({
      message: 'Follow-up recorded successfully',
      followUpStatus: followUpStatus || delivery.followUpStatus,
      readyForRetry: followUpStatus === 'COMPLETED',
    });
  } catch (err) {
    next(err);
  }
};

export const startFollowUp = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const { notes } = req.body;

    const delivery = await prisma.delivery.findUnique({ where: { id } });
    if (!delivery) throw new AppError('Delivery not found', 404);
    if (delivery.status !== 'FAILED') throw new AppError('Only failed deliveries can be followed up', 400);

    await prisma.delivery.update({
      where: { id },
      data: { followUpStatus: 'IN_PROGRESS', followedUpAt: new Date(), followedUpById: req.user!.id, followUpNotes: notes || 'Follow-up started' },
    });

    await createAuditLog({
      entityType: 'Delivery',
      entityId: id,
      action: 'FOLLOW_UP_START',
      newValues: { followUpStatus: 'IN_PROGRESS' },
      userId: req.user!.id,
    });

    res.json({ message: 'Follow-up started', followUpStatus: 'IN_PROGRESS' });
  } catch (err) {
    next(err);
  }
};

export const completeFollowUp = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const { notes, readyForRetry = true } = req.body;

    const delivery = await prisma.delivery.findUnique({ where: { id }, include: { order: true } });
    if (!delivery) throw new AppError('Delivery not found', 404);
    if (delivery.status !== 'FAILED') throw new AppError('Only failed deliveries can be followed up', 400);

    await prisma.$transaction(async (tx) => {
      await tx.delivery.update({
        where: { id },
        data: { followUpStatus: 'COMPLETED', followedUpAt: new Date(), followedUpById: req.user!.id, followUpNotes: notes },
      });
      if (readyForRetry) {
        await tx.order.update({ where: { id: delivery.orderId }, data: { status: 'READY_FOR_DELIVERY' } });
        await tx.orderStatusLog.create({
          data: {
            orderId: delivery.orderId,
            fromStatus: 'FAILED',
            toStatus: 'READY_FOR_DELIVERY',
            userId: req.user!.id,
            notes: `Follow-up completed by ${req.user!.role}. Ready for retry. ${notes || ''}`,
          },
        });
      }
    });

    await createAuditLog({
      entityType: 'Delivery',
      entityId: id,
      action: 'FOLLOW_UP_COMPLETE',
      newValues: { followUpStatus: 'COMPLETED', readyForRetry },
      userId: req.user!.id,
    });

    res.json({ message: 'Follow-up completed', followUpStatus: 'COMPLETED', readyForRetry });
  } catch (err) {
    next(err);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// PRICING CORRECTION (General Manager / System Admin only)
// ─────────────────────────────────────────────────────────────────────────────
// Lets a manager fix an order that was priced at the wrong tier — the classic
// case being a wholesale shop that was classified as a retail-type outlet, so
// every order for it silently picked the higher RETAIL price.
//
//   GET   /deliveries/:id/pricing  → preview (current line prices vs. each tier)
//   PATCH /deliveries/:id/pricing → apply: re-resolve every order line to the
//        chosen tier, recompute line + order totals, optionally reclassify the
//        outlet so future orders stop repeating the mistake, and — for already
//        delivered orders — adjust the salesperson's daily cash record by the
//        difference so recorded cash stays consistent with the new prices.
//
// For delivered orders the cash adjustment is only applied when that day's cash
// record is still unreconciled AND undeposited (the clean, common same-day case).
// If it has been reconciled or deposited the request fails closed with a message
// telling the manager to involve finance, rather than silently desyncing cash.
// ─────────────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────
// VAN STOCK FOR DELIVERY (General Manager / System Admin only)
// Returns all products currently on the salesperson's van stock for a delivery,
// so the admin can pick the correct replacement product in the swap-item flow.
// ─────────────────────────────────────────────────────────────────────────────
export const getDeliveryVanStock = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;

    const delivery = await prisma.delivery.findUnique({
      where: { id },
      select: { salespersonId: true },
    });
    if (!delivery) throw new AppError('Delivery not found', 404);
    if (!delivery.salespersonId) throw new AppError('Delivery has no salesperson assigned', 400);

    // Aggregate per-product totals across all batches on the van
    const stockRows = await prisma.salespersonStock.groupBy({
      by: ['productId'],
      where: { salespersonId: delivery.salespersonId, qtyBoxes: { gt: 0 } },
      _sum: { qtyBoxes: true },
    });

    const productIds = stockRows.map(r => r.productId);
    const products = await prisma.product.findMany({
      where: { id: { in: productIds } },
      select: {
        id: true, sku: true, name: true, flavor: true,
        skuConfig: { select: { piecesPerBox: true, uom: true } },
      },
    });
    const productMap = new Map(products.map(p => [p.id, p]));

    const result = stockRows.map(r => ({
      productId: r.productId,
      availableBoxes: r._sum.qtyBoxes ?? 0,
      product: productMap.get(r.productId) ?? null,
    }));

    res.json(result);
  } catch (err) {
    next(err);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// SWAP DELIVERY ITEM (General Manager / System Admin only)
//
// Allows an admin to correct a wrong product on a delivered order:
//   - Returns the old (wrong) product back to the salesperson's van stock
//   - Deducts the new (correct) product from the salesperson's van stock
//   - Replaces the delivery item and the corresponding order item with the new product
//   - Recalculates the customer charge based on new product + new quantity + correct price
//   - Adjusts the salesperson's daily cash record by the difference (if still unreconciled/undeposited)
//
// Body: { deliveryItemId, newProductId, newQty }
// ─────────────────────────────────────────────────────────────────────────────
export const swapDeliveryItem = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const { deliveryItemId, newProductId, newQty } = req.body as {
      deliveryItemId: string;
      newProductId: string;
      newQty: number;
    };

    if (!deliveryItemId || !newProductId || newQty == null) {
      throw new AppError('deliveryItemId, newProductId, and newQty are required', 400);
    }    if (!Number.isInteger(newQty) || newQty < 0) {
      throw new AppError('newQty must be a non-negative integer', 400);
    }

    const outcome = await prisma.$transaction(async (tx) => {
      // Load the delivery with all needed relations
      const delivery = await tx.delivery.findUnique({
        where: { id },
        include: {
          order: {
            include: {
              outlet: { select: { id: true, outletType: true } },
              items: true,
            },
          },
          items: true,
        },
      });
      if (!delivery) throw new AppError('Delivery not found', 404);
      if (!delivery.salespersonId) throw new AppError('Delivery has no salesperson assigned', 400);

      const isDelivered =
        delivery.status === 'DELIVERED' || delivery.status === 'PARTIALLY_DELIVERED';
      if (!isDelivered) {
        throw new AppError('Can only swap items on delivered orders', 400);
      }

      // Find the delivery item to swap — accept either deliveryItemId or orderItemId
      const deliveryItem = delivery.items.find(di => di.id === deliveryItemId || di.orderItemId === deliveryItemId);
      if (!deliveryItem) throw new AppError('Delivery item not found', 404);

      // Find the corresponding order item
      const orderItem = delivery.order.items.find(oi => oi.id === deliveryItem.orderItemId);
      if (!orderItem) throw new AppError('Order item not found', 404);

      const oldProductId = orderItem.productId;
      const oldQty = deliveryItem.deliveredBoxes ?? deliveryItem.originalBoxes;

      // Validate new product exists and is active
      const newProduct = await tx.product.findUnique({
        where: { id: newProductId },
        select: { id: true, name: true, flavor: true, isActive: true },
      });
      if (!newProduct) throw new AppError('New product not found', 404);
      if (!newProduct.isActive) throw new AppError('New product is not active', 400);

      // Resolve the new unit price using the outlet's tier
      const priceTier = outletTypeToPriceTier(delivery.order.outlet.outletType);
      const newUnitPrice = await resolvePriceByTier(newProductId, priceTier, tx);
      const newTotalPrice = round2(newUnitPrice * newQty);

      // Check new product availability on the van (skip the check if swapping to the same product)
      if (newProductId !== oldProductId) {
        const newStockAgg = await tx.salespersonStock.aggregate({
          where: {
            salespersonId: delivery.salespersonId,
            productId: newProductId,
            qtyBoxes: { gt: 0 },
          },
          _sum: { qtyBoxes: true },
        });
        const available = newStockAgg._sum.qtyBoxes ?? 0;
        if (available < newQty) {
          throw new AppError(
            `Insufficient van stock for ${newProduct.flavor || newProduct.name}: need ${newQty}, have ${available}`,
            400,
          );
        }
      } else {
        // Same product — check that the net change (newQty - oldQty) is covered
        if (newQty > oldQty) {
          const spStockAgg = await tx.salespersonStock.aggregate({
            where: {
              salespersonId: delivery.salespersonId,
              productId: oldProductId,
              qtyBoxes: { gt: 0 },
            },
            _sum: { qtyBoxes: true },
          });
          const available = spStockAgg._sum.qtyBoxes ?? 0;
          if (available < newQty - oldQty) {
            throw new AppError(
              `Insufficient van stock to cover the quantity increase: need ${newQty - oldQty} more, have ${available}`,
              400,
            );
          }
        }
      }

      // ── Stock adjustment ─────────────────────────────────────────────────────
      // Return the old product to the van (increase stock)
      if (oldProductId !== newProductId) {
        // Return old product: add back to whichever batch has remaining stock, or the first row
        const oldStockRows = await tx.salespersonStock.findMany({
          where: { salespersonId: delivery.salespersonId, productId: oldProductId },
          orderBy: { qtyBoxes: 'desc' },
          take: 1,
        });
        if (oldStockRows.length > 0) {
          await tx.salespersonStock.update({
            where: { id: oldStockRows[0].id },
            data: { qtyBoxes: { increment: oldQty } },
          });
        }
        // If no row exists for the old product (unusual — may have been fully moved out),
        // we can't restore without a batchId. Skip silently — the reconciliation handles it.
      } else if (newQty !== oldQty) {
        // Same product, different quantity — net adjust
        if (newQty < oldQty) {
          // Returning some boxes back (net return)
          const stockRows = await tx.salespersonStock.findMany({
            where: { salespersonId: delivery.salespersonId, productId: oldProductId },
            orderBy: { qtyBoxes: 'desc' },
            take: 1,
          });
          if (stockRows.length > 0) {
            await tx.salespersonStock.update({
              where: { id: stockRows[0].id },
              data: { qtyBoxes: { increment: oldQty - newQty } },
            });
          }
        }
      }

      // Deduct new product from the van (FEFO)
      if (newProductId !== oldProductId) {
        const newStockRows = await tx.salespersonStock.findMany({
          where: { salespersonId: delivery.salespersonId, productId: newProductId, qtyBoxes: { gt: 0 } },
          include: { batch: { select: { expiryDate: true } } },
          orderBy: { batch: { expiryDate: 'asc' } },
        });
        let remaining = newQty;
        for (const row of newStockRows) {
          if (remaining <= 0) break;
          const deduct = Math.min(row.qtyBoxes, remaining);
          await tx.salespersonStock.update({
            where: { id: row.id },
            data: { qtyBoxes: { decrement: deduct } },
          });
          remaining -= deduct;
        }
        if (remaining > 0) {
          throw new AppError('Ran out of van stock during deduction (concurrent change?). Please retry.', 409);
        }
      } else if (newQty > oldQty) {
        // Same product, more qty — deduct the extra
        const newStockRows = await tx.salespersonStock.findMany({
          where: { salespersonId: delivery.salespersonId, productId: newProductId, qtyBoxes: { gt: 0 } },
          include: { batch: { select: { expiryDate: true } } },
          orderBy: { batch: { expiryDate: 'asc' } },
        });
        let remaining = newQty - oldQty;
        for (const row of newStockRows) {
          if (remaining <= 0) break;
          const deduct = Math.min(row.qtyBoxes, remaining);
          await tx.salespersonStock.update({
            where: { id: row.id },
            data: { qtyBoxes: { decrement: deduct } },
          });
          remaining -= deduct;
        }
      }

      // ── Update order item with new product + price ───────────────────────────
      const oldUnitPrice = orderItem.unitPrice;
      const oldTotalPrice = orderItem.totalPrice;

      await tx.orderItem.update({
        where: { id: orderItem.id },
        data: {
          productId: newProductId,
          qtyBoxes: newQty,
          qtyPieces: newQty, // keep in sync (boxes = boxes in this system)
          unitPrice: newUnitPrice,
          totalPrice: newTotalPrice,
        },
      });

      // Recalculate order total
      const otherItems = delivery.order.items.filter(oi => oi.id !== orderItem.id);
      const otherItemsTotal = round2(otherItems.reduce((s, oi) => s + oi.totalPrice, 0));
      const newOrderTotal = round2(otherItemsTotal + newTotalPrice);
      const oldOrderTotal = round2(delivery.order.totalValue);

      await tx.order.update({
        where: { id: delivery.orderId },
        data: { totalValue: newOrderTotal },
      });

      // ── Update delivery item ─────────────────────────────────────────────────
      await tx.deliveryItem.update({
        where: { id: deliveryItem.id },
        data: {
          originalBoxes: newQty,
          adjustedBoxes: 0,
          additionalBoxes: 0,
          deliveredBoxes: newQty,
          variance: 0,
          adjustmentReason: `Product swapped from ${oldProductId} to ${newProductId} by admin`,
        },
      });

      // ── Cash record adjustment ───────────────────────────────────────────────
      let cashDelta: number | null = null;
      let cashWarning: string | null = null;
      if (delivery.deliveredAt) {
        const { dayStart, dayEnd } = getLocalDayRange(new Date(delivery.deliveredAt));
        const cashRecord = await tx.cashRecord.findFirst({
          where: {
            salespersonId: delivery.salespersonId,
            recordDate: { gte: dayStart, lte: dayEnd },
            reconciledAt: null,
            cashDeposited: { lte: 0.01 },
          },
          orderBy: { recordDate: 'asc' },
        });

        if (cashRecord) {
          // Delta = new delivered value - old delivered value for this item
          const oldItemCash = round2(oldQty * oldUnitPrice);
          const newItemCash = round2(newQty * newUnitPrice);
          cashDelta = round2(newItemCash - oldItemCash);
          if (cashDelta !== 0) {
            await tx.cashRecord.update({
              where: { id: cashRecord.id },
              data: {
                cashCollected: { increment: cashDelta },
                variance:      { increment: cashDelta },
              },
            });
          }
        }
        // If no unreconciled/undeposited cash record found, skip cash adjustment
        // and return a warning so the admin knows to handle it manually via finance.
        if (!cashRecord) {
          const anyRecord = await tx.cashRecord.findFirst({
            where: { salespersonId: delivery.salespersonId, recordDate: { gte: dayStart, lte: dayEnd } },
          });
          if (anyRecord) {
            cashWarning = anyRecord.reconciledAt
              ? "Cash already reconciled — ask finance to adjust the cash manually."
              : "Cash already deposited — ask finance to adjust the cash manually.";
          }
        }
      }

      return {
        oldProductId,
        newProductId,
        oldQty,
        newQty,
        oldOrderTotal,
        newOrderTotal,
        cashDelta,
        cashWarning,
      };
    });

    await createAuditLog({
      entityType: 'Delivery',
      entityId: id,
      action: 'ITEM_SWAP',
      oldValues: { productId: outcome.oldProductId, qty: outcome.oldQty, orderTotal: outcome.oldOrderTotal },
      newValues: { productId: outcome.newProductId, qty: outcome.newQty, orderTotal: outcome.newOrderTotal, cashDelta: outcome.cashDelta },
      userId: req.user!.id,
    });

    res.json({
      message: 'Delivery item swapped successfully',
      newOrderTotal: outcome.newOrderTotal,
      cashDelta: outcome.cashDelta,
      cashWarning: outcome.cashWarning,
    });
  } catch (err) {
    next(err);
  }
};

export const getDeliveryPricing = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;

    const delivery = await prisma.delivery.findUnique({
      where: { id },
      include: {
        order: {
          include: {
            outlet: { select: { id: true, outletCode: true, name: true, outletType: true } },
            items: { include: { product: { select: { sku: true, name: true, flavor: true } } } },
          },
        },
        items: true,
        salesperson: { select: { id: true, name: true } },
      },
    });
    if (!delivery) throw new AppError('Delivery not found', 404);

    // Load both tier prices for every product in one query.
    const productIds = delivery.order.items.map((i: any) => i.productId);
    const tiers = await prisma.productPriceTier.findMany({
      where: { productId: { in: productIds } },
      select: { productId: true, tier: true, price: true },
    });
    const tierMap = new Map<string, { WHOLESALE?: number; RETAIL?: number }>();
    for (const t of tiers) {
      const entry = tierMap.get(t.productId) ?? {};
      entry[t.tier] = t.price;
      tierMap.set(t.productId, entry);
    }

    const currentTier: PriceTier = outletTypeToPriceTier(delivery.order.outlet.outletType);

    const items = delivery.order.items.map((oi: any) => ({
      orderItemId: oi.id,
      productName: oi.product?.flavor || oi.product?.name || oi.product?.sku || 'Product',
      productId: oi.productId,
      qtyBoxes: oi.qtyBoxes,
      currentUnitPrice: oi.unitPrice,
      currentLineTotal: oi.totalPrice,
      wholesalePrice: tierMap.get(oi.productId)?.WHOLESALE ?? null,
      retailPrice: tierMap.get(oi.productId)?.RETAIL ?? null,
    }));

    const sumTier = (tier: PriceTier) =>
      round2(
        items.reduce(
          (s, it) => s + ((tier === 'WHOLESALE' ? it.wholesalePrice : it.retailPrice) ?? 0) * it.qtyBoxes,
          0,
        ),
      );

    // Cash-consistency info for already-delivered orders (tells the UI whether an
    // auto cash adjustment would be allowed, before the manager clicks Apply).
    let cashInfo: {
      applicable: boolean;
      blockReason: string | null;
      cashCollected: number | null;
    } = { applicable: false, blockReason: null, cashCollected: null };

    const isDelivered = delivery.status === 'DELIVERED' || delivery.status === 'PARTIALLY_DELIVERED';
    if (isDelivered && delivery.salespersonId && delivery.deliveredAt) {
      const { dayStart, dayEnd } = getLocalDayRange(new Date(delivery.deliveredAt));
      const cashRecord = await prisma.cashRecord.findFirst({
        where: {
          salespersonId: delivery.salespersonId,
          recordDate: { gte: dayStart, lte: dayEnd },
          reconciledAt: null,
          cashDeposited: { lte: 0.01 },
        },
        orderBy: { recordDate: 'asc' },
      });

      let blockReason: string | null = null;
      if (!cashRecord) {
        const anyRecord = await prisma.cashRecord.findFirst({
          where: { salespersonId: delivery.salespersonId, recordDate: { gte: dayStart, lte: dayEnd } },
        });
        blockReason = !anyRecord
          ? "No cash record found for this delivery's date — cash cannot be auto-adjusted."
          : anyRecord.reconciledAt
          ? "That day's cash has already been reconciled by finance. Ask finance to correct it, or unreconcile it first."
          : "The salesperson has already deposited part of that day's cash — auto-adjusting would desync the deposit. Ask finance to handle the correction.";
      }
      cashInfo = {
        applicable: blockReason === null,
        blockReason,
        cashCollected: cashRecord?.cashCollected ?? null,
      };
    }

    res.json({
      deliveryId: delivery.id,
      orderNumber: delivery.order.orderNumber,
      outletName: delivery.order.outlet.name,
      outletType: delivery.order.outlet.outletType,
      currentTier,
      deliveryStatus: delivery.status,
      items,
      currentTotal: round2(delivery.order.totalValue),
      wholesaleTotal: sumTier('WHOLESALE'),
      retailTotal: sumTier('RETAIL'),
      cashInfo,
    });
  } catch (err) {
    next(err);
  }
};

export const updateDeliveryPricing = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const { tier, updateOutletType = true } = req.body as { tier: PriceTier; updateOutletType?: boolean };

    if (tier !== 'WHOLESALE' && tier !== 'RETAIL') {
      throw new AppError('Invalid tier. Must be WHOLESALE or RETAIL.', 400);
    }

    const outcome = await prisma.$transaction(async (tx) => {
      const delivery = await tx.delivery.findUnique({
        where: { id },
        include: {
          order: {
            include: {
              outlet: { select: { id: true, name: true, outletType: true } },
              items: true,
            },
          },
          items: true,
        },
      });
      if (!delivery) throw new AppError('Delivery not found', 404);
      if (delivery.order.status === 'CANCELLED') {
        throw new AppError('Cannot change pricing on a cancelled order.', 400);
      }

      const isDelivered = delivery.status === 'DELIVERED' || delivery.status === 'PARTIALLY_DELIVERED';

      // Resolve the new unit price for every order line (fail closed if a tier
      // price is missing for any product).
      const newPrices = await Promise.all(
        delivery.order.items.map(async (oi) => {
          const unitPrice = await resolvePriceByTier(oi.productId, tier, tx);
          return {
            orderItemId: oi.id,
            oldUnitPrice: oi.unitPrice,
            unitPrice,
            totalPrice: round2(unitPrice * oi.qtyBoxes),
          };
        }),
      );
      const newTotalValue = round2(newPrices.reduce((s, p) => s + p.totalPrice, 0));
      const oldTotalValue = round2(delivery.order.totalValue);

      // For delivered orders, adjust the salesperson's daily cash record by the
      // delta computed from the ACTUAL delivered boxes (not the ordered boxes).
      let cashDelta: number | null = null;
      if (isDelivered) {
        if (!delivery.salespersonId || !delivery.deliveredAt) {
          throw new AppError('Delivered order is missing a salesperson or delivered-at date; cannot adjust cash.', 400);
        }
        const { dayStart, dayEnd } = getLocalDayRange(new Date(delivery.deliveredAt));
        const cashRecord = await tx.cashRecord.findFirst({
          where: {
            salespersonId: delivery.salespersonId,
            recordDate: { gte: dayStart, lte: dayEnd },
            reconciledAt: null,
            cashDeposited: { lte: 0.01 },
          },
          orderBy: { recordDate: 'asc' },
        });
        if (!cashRecord) {
          const anyRecord = await tx.cashRecord.findFirst({
            where: { salespersonId: delivery.salespersonId, recordDate: { gte: dayStart, lte: dayEnd } },
          });
          throw new AppError(
            !anyRecord
              ? "No cash record found for this delivery's date; cannot adjust cash automatically."
              : anyRecord.reconciledAt
              ? "That day's cash has already been reconciled by finance. Ask finance to correct it, or unreconcile it first."
              : "The salesperson has already deposited part of that day's cash; auto-adjusting would desync the deposit. Ask finance to handle the correction.",
            400,
          );
        }

        const priceByOrderItem = new Map(newPrices.map((p) => [p.orderItemId, p.unitPrice]));
        const oldUnitByOrderItem = new Map(delivery.order.items.map((oi) => [oi.id, oi.unitPrice]));
        const hasDeliveryItems = delivery.items.length > 0;

        const oldCashAmount = hasDeliveryItems
          ? round2(
              delivery.items.reduce(
                (s, di) => s + (di.deliveredBoxes ?? 0) * (oldUnitByOrderItem.get(di.orderItemId) ?? 0),
                0,
              ),
            )
          : oldTotalValue;
        const newCashAmount = hasDeliveryItems
          ? round2(
              delivery.items.reduce(
                (s, di) => s + (di.deliveredBoxes ?? 0) * (priceByOrderItem.get(di.orderItemId) ?? 0),
                0,
              ),
            )
          : newTotalValue;

        cashDelta = round2(newCashAmount - oldCashAmount);
        // cashDelta is negative when lowering from retail → wholesale.
        await tx.cashRecord.update({
          where: { id: cashRecord.id },
          data: {
            cashCollected: { increment: cashDelta },
            variance: { increment: cashDelta },
          },
        });
      }

      // Apply the new line prices + totals.
      for (const p of newPrices) {
        await tx.orderItem.update({
          where: { id: p.orderItemId },
          data: { unitPrice: p.unitPrice, totalPrice: p.totalPrice },
        });
      }
      await tx.order.update({
        where: { id: delivery.orderId },
        data: { totalValue: newTotalValue }, // totalBoxes is unchanged
      });

      // Optionally reclassify the outlet so future orders pick the right tier.
      let outletTypeUpdated = false;
      if (updateOutletType) {
        const newOutletType = tier === 'WHOLESALE' ? 'WHOLESALE' : 'RETAIL';
        if (delivery.order.outlet.outletType !== newOutletType) {
          await tx.outlet.update({
            where: { id: delivery.order.outletId },
            data: { outletType: newOutletType },
          });
          outletTypeUpdated = true;
        }
      }

      return {
        oldTotalValue,
        newTotalValue,
        cashDelta,
        outletTypeUpdated,
        oldOutletType: delivery.order.outlet.outletType,
      };
    });

    await createAuditLog({
      entityType: 'Delivery',
      entityId: id,
      action: 'PRICING_CORRECTION',
      oldValues: { totalValue: outcome.oldTotalValue, outletType: outcome.oldOutletType },
      newValues: { tier, totalValue: outcome.newTotalValue, updateOutletType, cashDelta: outcome.cashDelta, outletTypeUpdated: outcome.outletTypeUpdated },
      userId: req.user!.id,
    });

    res.json({
      message: 'Pricing updated',
      tier,
      newTotalValue: outcome.newTotalValue,
      cashDelta: outcome.cashDelta,
      outletTypeUpdated: outcome.outletTypeUpdated,
    });
  } catch (err) {
    next(err);
  }
};
