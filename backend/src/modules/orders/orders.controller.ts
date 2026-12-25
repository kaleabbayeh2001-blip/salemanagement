import { Response, NextFunction } from 'express';
import { OrderStatus, UserRole } from '@prisma/client';
import { prisma } from '../../config/database';
import { AppError } from '../../middleware/errorHandler';
import { AuthRequest } from '../../middleware/auth.middleware';
import { resolveUnitPrice } from '../../utils/pricingHelper';
import { createAuditLog, generateNumber, getLocalDayRange } from '../../utils/auditHelper';

// ─────────────────────────────────────────────────────────────────────────────
// In-process idempotency cache for POST /orders
// Prevents duplicate orders when a client retries a request (network hiccup,
// double-tap that slips past the frontend guard, etc.)
// TTL: 5 minutes — long enough to cover any retry window
// ─────────────────────────────────────────────────────────────────────────────
interface IdempotencyEntry {
  statusCode: number;
  body: any;
  expiresAt: number;
}
const idempotencyCache = new Map<string, IdempotencyEntry>();
const IDEMPOTENCY_TTL_MS = 5 * 60 * 1000; // 5 minutes

// Evict expired entries periodically so the Map doesn't grow indefinitely
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of idempotencyCache.entries()) {
    if (now >= entry.expiresAt) idempotencyCache.delete(key);
  }
}, 60_000);

// Valid status transitions per role
const ALLOWED_TRANSITIONS: Record<UserRole, Partial<Record<OrderStatus, OrderStatus[]>>> = {
  ORDER_BOOKER: {
    DRAFT: ['SUBMITTED'],
    SUBMITTED: ['DRAFT'],  // can retract before confirmed
  },
  GENERAL_MANAGER: {
    SUBMITTED: ['CONFIRMED', 'CANCELLED'],
    CONFIRMED: ['APPROVED', 'CANCELLED'],
    APPROVED: ['READY_FOR_DELIVERY'],
  },
  ACCOUNTANT: {
    APPROVED: ['READY_FOR_DELIVERY'],
  },
  SALES_PERSON: {
    READY_FOR_DELIVERY: ['DISPATCHED'],
    DISPATCHED: ['DELIVERED', 'PARTIALLY_DELIVERED', 'FAILED'],
  },
  STOREKEEPER: {
    APPROVED: ['READY_FOR_DELIVERY'],
  },
  SYSTEM_ADMIN: {
    DRAFT: ['SUBMITTED', 'CONFIRMED', 'APPROVED', 'CANCELLED'],
    SUBMITTED: ['CONFIRMED', 'APPROVED', 'CANCELLED'],
    CONFIRMED: ['APPROVED', 'CANCELLED'],
    APPROVED: ['READY_FOR_DELIVERY', 'CANCELLED'],
    READY_FOR_DELIVERY: ['DISPATCHED'],
    DISPATCHED: ['DELIVERED', 'PARTIALLY_DELIVERED', 'FAILED'],
  },
};

export const getOrders = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { status, routeId, date, dateFrom, dateTo, outletId, orderBookerId, page = '1', limit = '20' } = req.query;
    const skip = (parseInt(page as string) - 1) * parseInt(limit as string);

    const where: any = {};

    // Role-based data scoping
    if (req.user!.role === 'ORDER_BOOKER') {
      where.orderBookerId = req.user!.id;
    } else if (req.user!.role === 'SALES_PERSON') {
      where.delivery = { salespersonId: req.user!.id };
    }

    if (status) where.status = status;
    if (routeId) where.routeId = routeId;
    if (outletId) where.outletId = outletId;
    if (orderBookerId) where.orderBookerId = orderBookerId;

    // Single-day shorthand: ?date=YYYY-MM-DD
    if (date) {
      const d = new Date(date as string);
      where.orderDate = {
        gte: new Date(d.setHours(0, 0, 0, 0)),
        lt:  new Date(d.setHours(23, 59, 59, 999)),
      };
    }

    // Date range: ?dateFrom=YYYY-MM-DD&dateTo=YYYY-MM-DD
    if (!date && (dateFrom || dateTo)) {
      where.orderDate = {};
      if (dateFrom) {
        const from = new Date(dateFrom as string);
        from.setHours(0, 0, 0, 0);
        where.orderDate.gte = from;
      }
      if (dateTo) {
        const to = new Date(dateTo as string);
        to.setHours(23, 59, 59, 999);
        where.orderDate.lte = to;
      }
    }

    const [orders, total] = await Promise.all([
      prisma.order.findMany({
        where,
        skip,
        take: parseInt(limit as string),
        orderBy: { orderDate: 'desc' },
        include: {
          outlet: { select: { outletCode: true, name: true, routeId: true } },
          orderBooker: { select: { name: true, employeeCode: true } },
          route: {
            include: {
              users: {
                where: { role: 'SALES_PERSON' },
                select: { id: true, name: true, employeeCode: true },
              },
            },
          },
          items: { include: { product: { select: { sku: true, name: true, flavor: true } } } },
          delivery: { select: { status: true, salesperson: { select: { name: true } } } },
          _count: { select: { items: true } },
        },
      }),
      prisma.order.count({ where }),
    ]);

    res.json({ data: orders, total, page: parseInt(page as string), limit: parseInt(limit as string) });
  } catch (err) {
    next(err);
  }
};

export const getMyOrders = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    // For Order Booker: show their booked orders
    // For Sales Person: show orders they created OR are assigned to deliver
    const where: any = {
      orderDate: { gte: today, lt: tomorrow },
    };

    if (req.user!.role === 'ORDER_BOOKER') {
      where.orderBookerId = req.user!.id;
    } else if (req.user!.role === 'SALES_PERSON') {
      where.OR = [
        { orderBookerId: req.user!.id }, // Orders they created
        { delivery: { salespersonId: req.user!.id } }, // Orders assigned to them for delivery
      ];
    }

    const orders = await prisma.order.findMany({
      where,
      include: {
        outlet: { select: { outletCode: true, name: true, gpsLat: true, gpsLng: true, address: true } },
        orderBooker: { select: { id: true, name: true, employeeCode: true } },
        route: {
          include: {
            users: {
              where: { role: 'SALES_PERSON' },
              select: { id: true, name: true, employeeCode: true },
            },
          },
        },
        items: { include: { product: { select: { sku: true, name: true, flavor: true } } } },
        delivery: { 
          select: { 
            id: true,
            status: true, 
            salesperson: { select: { name: true } },
            items: true,
          } 
        },
      },
      orderBy: { orderDate: 'desc' },
    });

    res.json(orders);
  } catch (err) {
    next(err);
  }
};

export const getPreviousDayOrders = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    // Order Booker views yesterday's orders and their delivery status
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    yesterday.setHours(0, 0, 0, 0);
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const where: any = {
      orderDate: { gte: yesterday, lt: today },
    };

    if (req.user!.role === 'ORDER_BOOKER') {
      where.orderBookerId = req.user!.id;
    }

    const orders = await prisma.order.findMany({
      where,
      include: {
        outlet: { select: { outletCode: true, name: true, phone: true } },
        orderBooker: { select: { id: true, name: true, employeeCode: true } },
        route: {
          include: {
            users: {
              where: { role: 'SALES_PERSON' },
              select: { id: true, name: true, employeeCode: true },
            },
          },
        },
        items: { include: { product: { select: { sku: true, name: true, flavor: true } } } },
        delivery: {
          include: {
            salesperson: { select: { name: true } },
            items: true,
          },
        },
      },
      orderBy: { orderDate: 'desc' },
    });

    res.json(orders);
  } catch (err) {
    next(err);
  }
};

export const getOrderById = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const order = await prisma.order.findUnique({
      where: { id: req.params.id },
      include: {
        outlet: true,
        orderBooker: { select: { id: true, name: true, employeeCode: true } },
        route: {
          include: {
            users: {
              where: { role: 'SALES_PERSON' },
              select: { id: true, name: true, employeeCode: true },
            },
          },
        },
        items: {
          include: {
            product: {
              include: { skuConfig: true, brand: true },
            },
          },
        },
        delivery: {
          include: {
            salesperson: { select: { name: true } },
            items: true,
          },
        },
        statusLogs: {
          include: { user: { select: { name: true, role: true } } },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!order) throw new AppError('Order not found', 404);
    res.json(order);
  } catch (err) {
    next(err);
  }
};

export const getOrderTimeline = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const logs = await prisma.orderStatusLog.findMany({
      where: { orderId: req.params.id },
      include: { user: { select: { name: true, role: true } } },
      orderBy: { createdAt: 'asc' },
    });
    res.json(logs);
  } catch (err) {
    next(err);
  }
};

export const createOrder = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    // ── Idempotency guard ────────────────────────────────────────────────────
    // The frontend sends a unique key per order attempt. If we have already
    // processed this key successfully, return the cached result immediately
    // without creating a second order.
    const idempotencyKey = req.headers['x-idempotency-key'] as string | undefined;
    if (idempotencyKey) {
      const cached = idempotencyCache.get(`${req.user!.id}:${idempotencyKey}`);
      if (cached && Date.now() < cached.expiresAt) {
        return res.status(cached.statusCode).json(cached.body);
      }
    }
    // ────────────────────────────────────────────────────────────────────────

    const { outletId, routeId, deliveryDate, notes, items, salespersonId: bodySalespersonId } = req.body;

    if (!outletId || !routeId || !items?.length) {
      throw new AppError('outletId, routeId and items are required', 400);
    }

    const isSalesPerson = req.user!.role === 'SALES_PERSON';

    // Sales person is delivering themselves — use their own id automatically.
    // Order bookers no longer pick a salesperson; managers/admins assign later.
    // If bodySalespersonId is provided (e.g. admin creating on behalf), it is accepted.
    const resolvedSalespersonId: string | undefined = isSalesPerson
      ? req.user!.id
      : (bodySalespersonId ?? undefined);

    // Validate outlet and optionally the salesperson in parallel
    const [outlet, salesperson] = await Promise.all([
      prisma.outlet.findUnique({ where: { id: outletId } }),
      resolvedSalespersonId
        ? prisma.user.findUnique({ where: { id: resolvedSalespersonId } })
        : Promise.resolve(null),
    ]);
    if (!outlet) throw new AppError('Outlet not found', 404);
    if (resolvedSalespersonId) {
      if (!salesperson) throw new AppError('Sales Person not found', 404);
      if (salesperson.role !== 'SALES_PERSON') throw new AppError('Selected user is not a Sales Person', 400);
    }

    // Fetch all products in one query instead of N separate queries (was N+1 pattern)
    const productIds: string[] = items.map((i: { productId: string }) => i.productId);
    const [products, count] = await Promise.all([
      prisma.product.findMany({
        where: { id: { in: productIds } },
        include: { skuConfig: true },
      }),
      prisma.order.count(),
    ]);

    const productMap = new Map(products.map(p => [p.id, p]));

    // Resolve prices using tier lookup — async, one DB hit per unique product
    const enrichedItems = await Promise.all(
      items.map(async (item: { productId: string; qtyBoxes: number; qtyPieces?: number }) => {
        const product = productMap.get(item.productId);
        if (!product) throw new AppError(`Product ${item.productId} not found`, 404);
        if (!product.skuConfig) throw new AppError(`No SKU config for product ${item.productId}`, 400);

        const unitPrice  = await resolveUnitPrice(item.productId, outlet.outletType);
        const totalPrice = unitPrice * item.qtyBoxes;

        return {
          productId: item.productId,
          qtyBoxes:  item.qtyBoxes,
          qtyPieces: item.qtyPieces || 0,
          unitPrice,
          totalPrice,
        };
      }),
    );

    const totalBoxes = enrichedItems.reduce((s: number, i: any) => s + i.qtyBoxes, 0);
    const totalValue = enrichedItems.reduce((s: number, i: any) => s + i.totalPrice, 0);

    // Generate order number (count fetched in parallel above)
    const orderNumber = generateNumber('ORD', count);

    const order = await prisma.$transaction(async (tx) => {
      // Create the order with assigned sales person
      const createdOrder = await tx.order.create({
        data: {
          orderNumber,
          outletId,
          orderBookerId: req.user!.id,
          salespersonId: resolvedSalespersonId,
          routeId,
          deliveryDate: new Date(),
          notes,
          // SP orders skip the approval pipeline — they are immediately delivered
          status: isSalesPerson ? 'DELIVERED' : 'SUBMITTED',
          totalBoxes,
          totalValue,
          items: { create: enrichedItems },
          statusLogs: {
            create: {
              toStatus: isSalesPerson ? 'DELIVERED' : 'SUBMITTED',
              userId: req.user!.id,
              notes: isSalesPerson
                ? 'Order created and auto-delivered by Sales Person at outlet'
                : resolvedSalespersonId && salesperson
                  ? `Order created by Order Booker and assigned to Sales Person (${salesperson.name})`
                  : 'Order created by Order Booker — salesperson not yet assigned',
            },
          },
        },
        include: {
          items: { include: { product: { select: { sku: true, name: true } } } },
          outlet: { select: { outletCode: true, name: true, gpsLat: true, gpsLng: true } },
          orderBooker: { select: { id: true, name: true, employeeCode: true } },
          salesperson: { select: { id: true, name: true, employeeCode: true } },
          route: {
            include: {
              users: {
                where: { role: 'SALES_PERSON' },
                select: { id: true, name: true, employeeCode: true },
              },
            },
          },
        },
      });

      // Create delivery record
      const delivery = await tx.delivery.create({
        data: {
          orderId: createdOrder.id,
          // salespersonId is nullable after migration — cast to satisfy pre-migration Prisma client
          salespersonId: resolvedSalespersonId as string,
          scheduledDate: new Date(),
          // SP orders: auto-confirm delivery immediately
          status: isSalesPerson ? 'DELIVERED' : 'PENDING',
          deliveredAt: isSalesPerson ? new Date() : undefined,
        },
      });

      // Create delivery items — built after the FEFO deduction loop (SP path)
      // so batchId can be populated. For OB path (not SP), created here as empty placeholders.
      const deliveryItems = isSalesPerson
        ? [] // SP delivery items are built after FEFO loop below with batchId populated
        : enrichedItems.map((item: any) => {
            const orderItem = createdOrder.items.find(oi => oi.productId === item.productId);
            if (!orderItem?.id) throw new AppError(`Order item not found for product ${item.productId}`, 500);
            return {
              deliveryId: delivery.id,
              orderItemId: orderItem.id,
              deliveredBoxes: 0,
              variance: 0,
            };
          });

      // Use createMany for OB path — single INSERT instead of one per item
      if (!isSalesPerson && deliveryItems.length > 0) {
        await tx.deliveryItem.createMany({ data: deliveryItems });
      }

      // ── SP auto-delivery: deduct SalespersonStock + update cash record ──
      // Fix #3: SP direct sales MUST deduct from SalespersonStock (stock pre-issued
      // via GIN). Warehouse Inventory is NOT touched. If the SP has insufficient
      // carried stock, the sale is blocked with a clear error.
      if (isSalesPerson) {
        // Validate and aggregate SP stock for all products BEFORE writing anything.
        // Products are ordered by batch expiry (FEFO) to match what confirmDelivery does.
        const spStockByProduct: Record<string, Array<{ id: string; batchId: string; qtyBoxes: number; expiryDate: Date | null }>> = {};

        for (const item of enrichedItems) {
          const spStockRows = await tx.salespersonStock.findMany({
            where: {
              salespersonId: req.user!.id,
              productId: item.productId,
              qtyBoxes: { gt: 0 },
            },
            include: { batch: { select: { expiryDate: true } } },
            orderBy: { batch: { expiryDate: 'asc' } },  // FEFO for SP stock
          });

          const totalAvailable = spStockRows.reduce((s, r) => s + r.qtyBoxes, 0);

          if (totalAvailable < item.qtyBoxes) {
            const product = await tx.product.findUnique({
              where: { id: item.productId },
              select: { name: true, sku: true },
            });
            throw new AppError(
              `INSUFFICIENT STOCK: ${product?.name ?? item.productId} — you have ${totalAvailable} box${totalAvailable === 1 ? '' : 'es'} on your van, need ${item.qtyBoxes}. ` +
              `Request a replenishment GIN from the storekeeper before making this sale.`,
              400
            );
          }

          spStockByProduct[item.productId] = spStockRows.map(r => ({
            id: r.id,
            batchId: r.batchId,
            qtyBoxes: r.qtyBoxes,
            expiryDate: r.batch.expiryDate,
          }));
        }

        // All stock validated — now write the deductions and audit records
        for (const item of enrichedItems) {
          const rows = spStockByProduct[item.productId];
          let remaining = item.qtyBoxes;
          let primaryBatchId: string | null = null;
          let maxDeducted = 0;

          for (const row of rows) {
            if (remaining <= 0) break;
            const deduct = Math.min(row.qtyBoxes, remaining);

            await tx.salespersonStock.update({
              where: { id: row.id },
              data: { qtyBoxes: { decrement: deduct } },
            });

            // Track primary batch (largest deduction) for DeliveryItem.batchId
            if (deduct > maxDeducted) {
              maxDeducted = deduct;
              primaryBatchId = row.batchId;
            }

            // Audit trail: record each batch-level deduction from SP stock
            await tx.stockAdjustment.create({
              data: {
                productId: item.productId,
                batchId: row.batchId,
                warehouseId:   null,
                salespersonId: req.user!.id,
                adjustQty: -deduct,
                reason: 'SP_DIRECT_SALE',
                notes: `SP direct sale order ${orderNumber} at outlet ${outlet.outletCode || outletId}`,
                adjustedBy: req.user!.id,
              },
            });

            remaining -= deduct;
          }

          // Create DeliveryItem for this SP direct sale with batchId populated
          const orderItem = createdOrder.items.find(oi => oi.productId === item.productId);
          if (!orderItem?.id) throw new AppError(`Order item not found for product ${item.productId}`, 500);
          await tx.deliveryItem.create({
            data: {
              deliveryId:      delivery.id,
              orderItemId:     orderItem.id,
              originalBoxes:   item.qtyBoxes,
              adjustedBoxes:   0,
              additionalBoxes: 0,
              deliveredBoxes:  item.qtyBoxes,
              variance:        0,
              batchId:         primaryBatchId,
            },
          });
        }

        // Update cash record for today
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
          // Atomic increment — prevents lost-update race when two SP sales are
          // confirmed concurrently. The DB handles the addition in a single operation
          // so no two transactions can overwrite each other's value.
          await tx.cashRecord.update({
            where: { id: existingCash.id },
            data: {
              cashCollected: { increment: totalValue },
              variance:      { increment: totalValue },
            },
          });
        } else {
          await tx.cashRecord.create({
            data: {
              salespersonId: req.user!.id,
              cashCollected: totalValue,
              cashDeposited: 0,
              variance: totalValue,
              notes: 'Auto-created from SP order auto-delivery',
            },
          });
        }

        // Update outlet dates
        await tx.outlet.update({
          where: { id: outletId },
          data: {
            lastOrderDate: new Date(),
            lastDeliveryDate: new Date(),
            status: 'ACTIVE',
            notOrderedReason: null,
          },
        });

        // Record productive OutletVisit so the SP's KPI Productive Outlets count is correct.
        // Deduplicate: one per outlet per SP per day. If a (non-productive) visit already
        // exists for today (e.g. from outlet registration), UPGRADE it to productive instead
        // of inserting a second row — otherwise "Outlets Visited" counts the same outlet twice.
        const { dayStart: visitDayStart, dayEnd: visitDayEnd } = getLocalDayRange();
        const existingVisit = await tx.outletVisit.findFirst({
          where: {
            outletId,
            userId: req.user!.id,
            visitDate: { gte: visitDayStart, lte: visitDayEnd },
          },
        });
        if (!existingVisit) {
          await tx.outletVisit.create({
            data: {
              outletId,
              userId: req.user!.id,
              isProductive: true,
              notes: `Auto-recorded: SP direct sale ${orderNumber}`,
            },
          });
        } else if (!existingVisit.isProductive) {
          await tx.outletVisit.update({
            where: { id: existingVisit.id },
            data: {
              isProductive: true,
              notes: `Auto-updated: SP direct sale ${orderNumber}`,
            },
          });
        }
      }

      return createdOrder;
    });

    // Update outlet last order date (OB flow only; SP handles it inside the transaction)
    if (!isSalesPerson) {
      await prisma.outlet.update({
        where: { id: outletId },
        data: { lastOrderDate: new Date(), notOrderedReason: null },
      });

      // Record an OutletVisit (non-productive) for the Order Booker so their
      // "Outlet Visited" KPI count increases when they place an order.
      // Productive Outlet (+1) is recorded separately in confirmDelivery when
      // the Sales Person delivers. Deduplicate: one visit per outlet per OB per day.
      const { dayStart: visitDayStart, dayEnd: visitDayEnd } = getLocalDayRange();
      const existingObVisit = await prisma.outletVisit.findFirst({
        where: {
          outletId,
          userId: req.user!.id,
          visitDate: { gte: visitDayStart, lte: visitDayEnd },
        },
      });
      if (!existingObVisit) {
        await prisma.outletVisit.create({
          data: {
            outletId,
            userId: req.user!.id,
            isProductive: false,
            notes: `Auto-recorded: order booker visit for order ${orderNumber}`,
          },
        });
      }
    }

    // Fire audit log asynchronously — non-critical, no need to block the response
    createAuditLog({
      entityType: 'Order',
      entityId: order.id,
      action: isSalesPerson ? 'CREATE_AT_OUTLET_AUTO_DELIVERED' : 'CREATE',
      newValues: {
        orderNumber,
        totalBoxes,
        totalValue,
        salespersonId: resolvedSalespersonId,
        salespersonName: salesperson?.name ?? null,
        status: isSalesPerson ? 'DELIVERED' : 'SUBMITTED',
        createdBy: isSalesPerson ? 'SALES_PERSON' : 'ORDER_BOOKER',
        autoDelivered: isSalesPerson,
      },
      userId: req.user!.id,
    }).catch((err) => console.error('Audit log failed for order', order.id, err));

    // ── Cache result for idempotency ─────────────────────────────────────────
    if (idempotencyKey) {
      idempotencyCache.set(`${req.user!.id}:${idempotencyKey}`, {
        statusCode: 201,
        body: order,
        expiresAt: Date.now() + IDEMPOTENCY_TTL_MS,
      });
    }
    // ────────────────────────────────────────────────────────────────────────

    res.status(201).json(order);
  } catch (err) {
    next(err);
  }
};

export const updateOrderStatus = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const { status, notes, failureReason } = req.body;
    const userRole = req.user!.role;

    const order = await prisma.order.findUnique({ where: { id } });
    if (!order) throw new AppError('Order not found', 404);

    const allowed = ALLOWED_TRANSITIONS[userRole]?.[order.status] || [];
    if (!allowed.includes(status as OrderStatus)) {
      throw new AppError(
        `You cannot change order status from ${order.status} to ${status} as ${userRole}`,
        403
      );
    }

    const updatedOrder = await prisma.$transaction(async (tx) => {
      // Create status log
      await tx.orderStatusLog.create({
        data: {
          orderId: id,
          fromStatus: order.status,
          toStatus: status as OrderStatus,
          userId: req.user!.id,
          notes,
        },
      });

      // If moving to DISPATCHED, create Delivery record
      if (status === 'DISPATCHED') {
        const existingDelivery = await tx.delivery.findUnique({ where: { orderId: id } });
        if (!existingDelivery) {
          throw new AppError('No delivery assignment found for this order', 400);
        }
        if (!existingDelivery.salespersonId) {
          throw new AppError('Cannot dispatch — no salesperson has been assigned to this order yet', 400);
        }
        await tx.delivery.update({
          where: { orderId: id },
          data: { status: 'IN_TRANSIT' },
        });
      }

      // If DELIVERED or FAILED, update delivery record
      if (status === 'DELIVERED' || status === 'PARTIALLY_DELIVERED') {
        await tx.delivery.update({
          where: { orderId: id },
          data: {
            status: status === 'DELIVERED' ? 'DELIVERED' : 'PARTIALLY_DELIVERED',
            deliveredAt: new Date(),
          },
        });
        await tx.outlet.update({
          where: { id: order.outletId },
          data: { lastDeliveryDate: new Date() },
        });
      }

      if (status === 'FAILED') {
        if (!failureReason) throw new AppError('Failure reason is required for failed deliveries', 400);
        await tx.delivery.update({
          where: { orderId: id },
          data: {
            status: 'FAILED',
            failureReason,
            failureNotes: notes,
          },
        });
      }

      return tx.order.update({
        where: { id },
        data: { status: status as OrderStatus, updatedAt: new Date() },
      });
    });

    await createAuditLog({
      entityType: 'Order',
      entityId: id,
      action: 'STATUS_CHANGE',
      oldValues: { status: order.status },
      newValues: { status },
      userId: req.user!.id,
    });

    res.json(updatedOrder);
  } catch (err) {
    next(err);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// Assign (or reassign) a salesperson to an unassigned order.
// Only GENERAL_MANAGER and SYSTEM_ADMIN may call this endpoint.
// The order must still be in an assignable state (not yet dispatched/delivered).
// ─────────────────────────────────────────────────────────────────────────────
export const assignSalesperson = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const { salespersonId } = req.body;

    if (!salespersonId) throw new AppError('salespersonId is required', 400);

    const [order, salesperson] = await Promise.all([
      prisma.order.findUnique({ where: { id }, include: { delivery: true } }),
      prisma.user.findUnique({ where: { id: salespersonId } }),
    ]);

    if (!order) throw new AppError('Order not found', 404);
    if (!salesperson) throw new AppError('Sales Person not found', 404);
    if (salesperson.role !== 'SALES_PERSON') throw new AppError('Selected user is not a Sales Person', 400);

    // Block assignment once the salesperson has already started work on it
    const LOCKED_STATUSES: OrderStatus[] = ['DISPATCHED', 'DELIVERED', 'PARTIALLY_DELIVERED', 'FAILED', 'CANCELLED'];
    if (LOCKED_STATUSES.includes(order.status)) {
      throw new AppError(`Cannot assign salesperson — order is already ${order.status}`, 400);
    }

    await prisma.$transaction(async (tx) => {
      // Update the order
      await tx.order.update({
        where: { id },
        data: { salespersonId },
      });

      // Update (or create if somehow missing) the delivery record
      if (order.delivery) {
        await tx.delivery.update({
          where: { orderId: id },
          data: { salespersonId },
        });
      } else {
        await tx.delivery.create({
          data: {
            orderId: id,
            salespersonId,
            scheduledDate: new Date(),
            status: 'PENDING',
          },
        });
      }

      // Status log
      await tx.orderStatusLog.create({
        data: {
          orderId: id,
          fromStatus: order.status,
          toStatus: order.status, // status doesn't change, just the assignment
          userId: req.user!.id,
          notes: `Salesperson assigned: ${salesperson.name} (by ${req.user!.role})`,
        },
      });
    });

    await createAuditLog({
      entityType: 'Order',
      entityId: id,
      action: 'ASSIGN_SALESPERSON',
      oldValues: { salespersonId: order.salespersonId },
      newValues: { salespersonId, salespersonName: salesperson.name },
      userId: req.user!.id,
    });

    res.json({ success: true, salespersonId, salespersonName: salesperson.name });
  } catch (err) {
    next(err);
  }
};
