import { Response, NextFunction } from 'express';
import { prisma } from '../../config/database';
import { AuthRequest } from '../../middleware/auth.middleware';
import { AppError } from '../../middleware/errorHandler';
import { getLocalDayRange } from '../../utils/auditHelper';

const getDateRange = (startDate?: string, endDate?: string) => {
  // When a date string like "2026-10-09" is passed, new Date("2026-10-09") parses
  // as midnight UTC — so start and end become identical and the range is empty.
  // Explicitly set start to 00:00:00 UTC and end to 23:59:59.999 UTC of the given day.
  const start = startDate
    ? new Date(`${startDate}T00:00:00.000Z`)
    : new Date(new Date().setHours(0, 0, 0, 0));
  const end = endDate
    ? new Date(`${endDate}T23:59:59.999Z`)
    : new Date(new Date().setHours(23, 59, 59, 999));
  return { start, end };
};

export const getGmDashboard = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    // ── Date range: accept startDate/endDate query params (YYYY-MM-DD); default to today ──
    const now = new Date();
    now.setHours(0, 0, 0, 0);

    let rangeStart: Date;
    let rangeEnd: Date;  // always inclusive upper bound (23:59:59.999)

    if (req.query.startDate && req.query.endDate) {
      rangeStart = new Date(`${req.query.startDate}T00:00:00.000Z`);
      rangeEnd   = new Date(`${req.query.endDate}T23:59:59.999Z`);
    } else {
      rangeStart = new Date(now);
      rangeEnd   = new Date(now);
      rangeEnd.setHours(23, 59, 59, 999);
    }

    const rangeFilter = { gte: rangeStart, lte: rangeEnd };
    const monthStart  = new Date(now.getFullYear(), now.getMonth(), 1);

    const [
      periodOrders,
      mtdOrders,
      periodDeliveries,
      periodFailed,
      periodVisits,
      activeOutlets,
      stockSummary,
      spStockSummary,
      cashPeriod,
    ] = await Promise.all([
      // Orders in selected range
      prisma.order.aggregate({
        where: { orderDate: rangeFilter },
        _sum: { totalBoxes: true, totalValue: true },
        _count: true,
      }),
      // MTD orders — only delivered/partially-delivered (always month-to-date regardless of filter)
      prisma.order.aggregate({
        where: {
          orderDate: { gte: monthStart },
          status: { in: ['DELIVERED', 'PARTIALLY_DELIVERED'] },
        },
        _sum: { totalBoxes: true, totalValue: true },
        _count: true,
      }),
      // Deliveries completed in selected range
      prisma.delivery.count({
        where: { scheduledDate: rangeFilter, status: 'DELIVERED' },
      }),
      // Failed deliveries in selected range
      prisma.delivery.count({
        where: { scheduledDate: rangeFilter, status: 'FAILED' },
      }),
      // Outlet visits in selected range
      prisma.outletVisit.aggregate({
        where: { visitDate: rangeFilter },
        _count: true,
      }),
      // Active outlets — always a live count
      prisma.outlet.count({ where: { status: 'ACTIVE' } }),
      // Warehouse stock — always live snapshot (no date filter)
      prisma.inventory.aggregate({ _sum: { qtyBoxes: true } }),
      // Salesperson carried stock — always live snapshot (no date filter)
      prisma.salespersonStock.aggregate({ _sum: { qtyBoxes: true } }),
      // Cash in selected range
      prisma.cashRecord.aggregate({
        where: { recordDate: rangeFilter },
        _sum: { cashCollected: true, cashDeposited: true },
      }),
    ]);

    // Orders by status for the selected range
    const ordersByStatus = await prisma.order.groupBy({
      by: ['status'],
      where: { orderDate: rangeFilter },
      _count: true,
      _sum: { totalBoxes: true },
    });

    // Top performing routes for the selected range
    const routePerformance = await prisma.order.groupBy({
      by: ['routeId'],
      where: { orderDate: rangeFilter },
      _sum: { totalBoxes: true, totalValue: true },
      _count: true,
      orderBy: { _sum: { totalValue: 'desc' } },
      take: 5,
    });

    const routeIds = routePerformance.map(r => r.routeId);
    const routes = await prisma.route.findMany({
      where: { id: { in: routeIds } },
      select: { id: true, name: true },
    });

    const routeData = routePerformance.map(r => ({
      ...r,
      route: routes.find(rt => rt.id === r.routeId),
    }));

    res.json({
      today: {
        ordersCount:    periodOrders._count,
        boxesOrdered:   periodOrders._sum.totalBoxes   || 0,
        salesValue:     periodOrders._sum.totalValue   || 0,
        deliveries:     periodDeliveries,
        failedDeliveries: periodFailed,
        visits:         periodVisits._count,
        cashCollected:  cashPeriod._sum.cashCollected  || 0,
        cashDeposited:  cashPeriod._sum.cashDeposited  || 0,
      },
      mtd: {
        ordersCount:  mtdOrders._count,
        boxesOrdered: mtdOrders._sum.totalBoxes || 0,
        salesValue:   mtdOrders._sum.totalValue || 0,
      },
      activeOutlets,
      // Total system stock = warehouse inventory + salesperson van stock.
      // Inventory drops when a GIN is issued (warehouse → van).
      // SalespersonStock drops when a delivery is confirmed (van → outlet).
      // Summing both ensures the dashboard reflects all boxes still in the system.
      // Stock is always a live snapshot — it does NOT filter by the selected date range.
      stockBoxes: (stockSummary._sum.qtyBoxes || 0) + (spStockSummary._sum.qtyBoxes || 0),
      ordersByStatus,
      topRoutes: routeData,
    });
  } catch (err) { next(err); }
};

export const getDailySalesReport = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { startDate, endDate, routeId, salespersonId, productId, outletId } = req.query;
    const { start, end } = getDateRange(startDate as string, endDate as string);

    const where: any = {
      orderDate: { gte: start, lte: end },
      status: { notIn: ['DRAFT', 'CANCELLED'] },
    };
    if (routeId)      where.routeId      = routeId;
    if (salespersonId) where.salespersonId = salespersonId;
    if (outletId)     where.outletId     = outletId;
    // Filter by product: only include orders that contain at least one item for the given product
    if (productId) {
      where.items = { some: { productId } };
    }

    const orders = await prisma.order.findMany({
      where,
      include: {
        outlet: { select: { outletCode: true, name: true } },
        orderBooker: { select: { name: true } },
        salesperson: { select: { name: true } },
        route: { select: { name: true } },
        items: { include: { product: { select: { sku: true, name: true, flavor: true } } } },
        delivery: { select: { status: true, deliveredAt: true } },
      },
      orderBy: { orderDate: 'desc' },
    });

    const summary = {
      totalOrders: orders.length,
      totalBoxes: orders.reduce((s, o) => s + o.totalBoxes, 0),
      totalValue: orders.reduce((s, o) => s + o.totalValue, 0),
      delivered: orders.filter(o => o.status === 'DELIVERED').length,
      failed: orders.filter(o => o.status === 'FAILED').length,
    };

    res.json({ summary, orders });
  } catch (err) { next(err); }
};

export const getDeliveryReport = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { startDate, endDate, salespersonId } = req.query;
    const { start, end } = getDateRange(startDate as string, endDate as string);

    const where: any = { scheduledDate: { gte: start, lte: end } };
    if (salespersonId) where.salespersonId = salespersonId;

    const deliveries = await prisma.delivery.findMany({
      where,
      include: {
        order: {
          include: {
            outlet: { select: { name: true } },
            items: true,
          },
        },
        salesperson: { select: { name: true } },
        items: { select: { deliveredBoxes: true, originalBoxes: true, adjustedBoxes: true, additionalBoxes: true, variance: true, adjustmentReason: true } },
      },
      orderBy: { scheduledDate: 'desc' },
    });

    const totalOrdered = deliveries.reduce((s, d) => s + d.order.totalBoxes, 0);
    const totalDelivered = deliveries
      .filter(d => d.status === 'DELIVERED' || d.status === 'PARTIALLY_DELIVERED')
      .reduce((s, d) => {
        // Use actual deliveredBoxes from DeliveryItem records when available
        const itemTotal = (d as any).items?.reduce((a: number, i: any) => a + (i.deliveredBoxes ?? 0), 0) ?? 0;
        return s + (itemTotal > 0 ? itemTotal : d.order.totalBoxes);
      }, 0);

    res.json({
      summary: {
        total: deliveries.length,
        delivered: deliveries.filter(d => d.status === 'DELIVERED').length,
        failed: deliveries.filter(d => d.status === 'FAILED').length,
        partial: deliveries.filter(d => d.status === 'PARTIALLY_DELIVERED').length,
        boxesOrdered: totalOrdered,
        boxesDelivered: totalDelivered,
        fulfillmentRate: totalOrdered > 0 ? ((totalDelivered / totalOrdered) * 100).toFixed(1) : '0',
      },
      deliveries,
    });
  } catch (err) { next(err); }
};

export const getKpiSalesperson = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { salespersonId, date } = req.query;
    const { start, end } = getDateRange(date as string, date as string);

    const userId = salespersonId as string || (req.user!.role === 'SALES_PERSON' ? req.user!.id : undefined);
    if (!userId) {
      return res.status(400).json({ error: 'salespersonId is required' });
    }

    // Fetch KPI targets dynamically from the database
    const today = new Date();
    const kpiTarget = await prisma.kpiTarget.findFirst({
      where: {
        userRole: 'SALES_PERSON',
        effectiveFrom: { lte: today },
      },
      orderBy: { effectiveFrom: 'desc' },
    });

    // Default targets if none set by GM
    const visitTarget = kpiTarget?.visitTarget ?? 80;
    const productiveTarget = kpiTarget?.productiveTarget ?? 40;
    const avgOrderTarget = kpiTarget?.avgOrderTarget ?? 2;

    const [visits, deliveries, cashAggregate] = await Promise.all([
      // Only count OutletVisit records where the visiting user has role SALES_PERSON.
      // This prevents contamination if the same userId is ever queried from another role's KPI endpoint.
      prisma.outletVisit.findMany({
        where: {
          userId,
          visitDate: { gte: start, lte: end },
          user: { role: 'SALES_PERSON' },
        },
      }),
      prisma.delivery.findMany({
        where: {
          salespersonId: userId,
          scheduledDate: { gte: start, lte: end },
        },
        include: { order: true },
      }),
      // Aggregate ALL cash records for the day — not just the first one
      prisma.cashRecord.aggregate({
        where: {
          salespersonId: userId,
          recordDate: { gte: start, lte: end },
        },
        _sum: { cashCollected: true, cashDeposited: true },
      }),
    ]);

    const totalVisits = visits.length;
    const productiveVisits = visits.filter(v => v.isProductive).length;
    const boxesDelivered = deliveries
      .filter(d => d.status === 'DELIVERED' || d.status === 'PARTIALLY_DELIVERED')
      .reduce((s, d) => s + d.order.totalBoxes, 0);

    const cashCollected = cashAggregate._sum.cashCollected || 0;
    const cashDeposited = cashAggregate._sum.cashDeposited || 0;
    const cashVariance = cashCollected - cashDeposited;

    res.json({
      outletsVisited: totalVisits,
      productiveOutlets: productiveVisits,
      visitTarget,
      productiveTarget,
      visitAchievement: totalVisits > 0 ? ((totalVisits / visitTarget) * 100).toFixed(1) : '0',
      productiveAchievement: productiveVisits > 0 ? ((productiveVisits / productiveTarget) * 100).toFixed(1) : '0',
      boxesDelivered,
      avgOrderTarget,
      deliveries: deliveries.length,
      deliveredCount: deliveries.filter(d => d.status === 'DELIVERED').length,
      failedCount: deliveries.filter(d => d.status === 'FAILED').length,
      deliveryFulfillmentRate: totalVisits > 0
        ? ((productiveVisits / totalVisits) * 100).toFixed(1)
        : '0',
      cashCollected,
      cashDeposited,
      cashVariance,
    });
  } catch (err) { next(err); }
};

export const getKpiOrderBooker = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { orderBookerId, date } = req.query;
    const { start, end } = getDateRange(date as string, date as string);

    const userId = orderBookerId as string || (req.user!.role === 'ORDER_BOOKER' ? req.user!.id : undefined);
    if (!userId) {
      return res.status(400).json({ error: 'orderBookerId is required' });
    }

    // Fetch KPI targets dynamically from the database
    const today = new Date();
    const kpiTarget = await prisma.kpiTarget.findFirst({
      where: {
        userRole: 'ORDER_BOOKER',
        effectiveFrom: { lte: today },
      },
      orderBy: { effectiveFrom: 'desc' },
    });

    // Default targets if none set by GM
    const visitTarget = kpiTarget?.visitTarget ?? 30;
    const productiveTarget = kpiTarget?.productiveTarget ?? 15;
    const avgOrderTarget = kpiTarget?.avgOrderTarget ?? 2;

    const [visits, orders, previousDayDeliveries] = await Promise.all([
      // Only count OutletVisit records where the visiting user has role ORDER_BOOKER.
      // This prevents visit records made by salespersons from leaking into OB KPI counts.
      prisma.outletVisit.findMany({
        where: {
          userId,
          visitDate: { gte: start, lte: end },
          user: { role: 'ORDER_BOOKER' },
        },
      }),
      prisma.order.findMany({
        where: {
          orderBookerId: userId,
          orderDate: { gte: start, lte: end },
        },
      }),
      // Previous day orders and their delivery status (for follow-up tracking)
      prisma.order.findMany({
        where: {
          orderBookerId: userId,
          delivery: { followedUpById: userId, followedUpAt: { gte: start, lte: end } },
        },
        include: { delivery: true },
      }),
    ]);

    const totalVisits = visits.length;
    const productiveVisits = visits.filter(v => v.isProductive).length;
    const totalBoxesOrdered = orders.reduce((s, o) => s + o.totalBoxes, 0);
    const avgOrder = orders.length > 0 ? (totalBoxesOrdered / orders.length) : 0;

    res.json({
      outletsVisited: totalVisits,
      productiveOutlets: productiveVisits,
      visitTarget,
      productiveTarget,
      visitAchievement: totalVisits > 0 ? ((totalVisits / visitTarget) * 100).toFixed(1) : '0',
      productiveAchievement: productiveVisits > 0 ? ((productiveVisits / productiveTarget) * 100).toFixed(1) : '0',
      ordersCreated: orders.length,
      boxesOrdered: totalBoxesOrdered,
      avgOrderBoxes: avgOrder.toFixed(1),
      avgOrderTarget,
      previousDayFollowUps: previousDayDeliveries.length,
      failedDeliveriesFollowedUp: previousDayDeliveries.filter(
        o => o.delivery?.status === 'FAILED' && o.delivery.followedUpAt
      ).length,
    });
  } catch (err) { next(err); }
};

export const getStockReport = async (_req: AuthRequest, res: Response, next: NextFunction) => {
  // Re-alias so we can read the user from the request
  const req = _req;
  try {
    // Determine warehouse scope:
    // - Storekeepers: all warehouses they are assigned to (multi-warehouse support)
    // - GM / Admin / Accountant: optional ?warehouseId= filter; omit for all warehouses
    let warehouseFilter: { warehouseId?: string | { in: string[] } } = {};
    let warehouseName: string | null = null;

    if (req.user?.role === 'STOREKEEPER') {
      const assignments = await prisma.userWarehouse.findMany({
        where: { userId: req.user.id },
        include: { warehouse: { select: { id: true, name: true, isActive: true } } },
        orderBy: [{ isPrimary: 'desc' }, { assignedAt: 'asc' }],
      });
      const active = assignments.filter(a => a.warehouse.isActive);

      // No active warehouse assignment — return an empty report rather than
      // leaking every warehouse's stock (empty filter would mean "all warehouses")
      if (active.length === 0) {
        return res.json({
          inventory: [],
          summary: [],
          stockTotals: { warehouseBoxes: 0, spBoxes: 0, totalBoxes: 0 },
          expiringProducts: [],
          warehouseName: null,
        });
      }

      // Storekeeper can optionally narrow to ONE of their warehouses via ?warehouseId=
      const requestedId = req.query.warehouseId as string | undefined;
      const requested = requestedId ? active.find(a => a.warehouse.id === requestedId) : undefined;

      if (requested) {
        warehouseFilter = { warehouseId: requested.warehouse.id };
        warehouseName = requested.warehouse.name;
      } else if (active.length === 1) {
        warehouseFilter = { warehouseId: active[0].warehouse.id };
        warehouseName = active[0].warehouse.name;
      } else if (active.length > 1) {
        warehouseFilter = { warehouseId: { in: active.map(a => a.warehouse.id) } };
        warehouseName = active.map(a => a.warehouse.name).join(' + ');
      }
    } else if (req.query.warehouseId) {
      const wh = await prisma.warehouse.findUnique({
        where: { id: req.query.warehouseId as string },
        select: { name: true },
      });
      if (wh) {
        warehouseFilter = { warehouseId: req.query.warehouseId as string };
        warehouseName = wh.name;
      }
    }

    const [inventory, summaryRaw, spStockRaw] = await Promise.all([
      prisma.inventory.findMany({
        where: warehouseFilter,
        include: {
          product: { include: { brand: true, skuConfig: true } },
          batch: true,
          warehouse: true,
        },
        orderBy: [{ product: { name: 'asc' } }, { batch: { expiryDate: 'asc' } }],
      }),
      // Warehouse stock grouped by product
      prisma.inventory.groupBy({
        by: ['productId'],
        where: warehouseFilter,
        _sum: { qtyBoxes: true },
      }),
      // Salesperson stock grouped by product
      prisma.salespersonStock.groupBy({
        by: ['productId'],
        _sum: { qtyBoxes: true },
      }),
    ]);

    // Enrich with available stock (already deducted when GIN approved)
    const enrichedInventory = inventory.map(inv => ({
      ...inv,
      availableBoxes: inv.qtyBoxes,
    }));

    // Build a map of SP stock per product for easy lookup
    const spStockMap: Record<string, number> = {};
    for (const sp of spStockRaw) {
      spStockMap[sp.productId] = (spStockMap[sp.productId] || 0) + (sp._sum.qtyBoxes || 0);
    }

    // Collect all unique product IDs across warehouse + SP stock
    const allProductIds = Array.from(
      new Set([...summaryRaw.map(s => s.productId), ...spStockRaw.map(s => s.productId)])
    );
    // Include skuConfig purchasePrice + brand so the financial
    // review can value stock at cost (not just count boxes).
    // purchasePrice is per box (see orders.controller.ts: totalPrice = unitPrice * qtyBoxes).
    const summaryProducts = await prisma.product.findMany({
      where: { id: { in: allProductIds } },
      include: {
        brand: { select: { name: true } },
        skuConfig: { select: { purchasePrice: true, uom: true, minimumBoxes: true } },
      },
    });
    const productMap = Object.fromEntries(summaryProducts.map(p => [p.id, p]));

    // Build warehouse stock map
    const whStockMap: Record<string, number> = {};
    for (const s of summaryRaw) {
      whStockMap[s.productId] = s._sum.qtyBoxes || 0;
    }

    // Combined summary: warehouse + salesperson stock per product
    const summary = allProductIds.map(productId => {
      const warehouseBoxes = whStockMap[productId] || 0;
      const spBoxes = spStockMap[productId] || 0;
      return {
        productId,
        product: productMap[productId] || null,
        warehouseBoxes,
        spBoxes,
        totalBoxes: warehouseBoxes + spBoxes,
        // Keep legacy _sum shape so existing code referencing _sum.qtyBoxes still works
        _sum: { qtyBoxes: warehouseBoxes },
      };
    }).sort((a, b) => (a.product?.name || '').localeCompare(b.product?.name || ''));

    // System-wide totals
    const totalWarehouseBoxes = summaryRaw.reduce((s, r) => s + (r._sum.qtyBoxes || 0), 0);
    const totalSpBoxes = spStockRaw.reduce((s, r) => s + (r._sum.qtyBoxes || 0), 0);
    const stockTotals = {
      warehouseBoxes: totalWarehouseBoxes,
      spBoxes: totalSpBoxes,
      totalBoxes: totalWarehouseBoxes + totalSpBoxes,
    };

    // Expiring in 30 days
    const thirtyDays = new Date();
    thirtyDays.setDate(thirtyDays.getDate() + 30);
    const expiring = enrichedInventory.filter(
      i => i.batch.expiryDate && i.batch.expiryDate <= thirtyDays && i.qtyBoxes > 0
    );

    res.json({
      inventory: enrichedInventory,
      summary,
      stockTotals,
      expiringProducts: expiring,
      warehouseName,
    });
  } catch (err) { next(err); }
};

export const getFailedDeliveryReport = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { startDate, endDate } = req.query;
    const { start, end } = getDateRange(startDate as string, endDate as string);

    const failed = await prisma.delivery.findMany({
      where: {
        status: 'FAILED',
        scheduledDate: { gte: start, lte: end },
      },
      include: {
        order: {
          include: {
            outlet: { select: { name: true, phone: true } },
            orderBooker: { select: { name: true } },
          },
        },
        salesperson: { select: { name: true } },
      },
    });

    // Group by reason
    const byReason: Record<string, number> = {};
    failed.forEach(d => {
      const reason = d.failureReason || 'UNKNOWN';
      byReason[reason] = (byReason[reason] || 0) + 1;
    });

    res.json({
      total: failed.length,
      byReason,
      followedUp: failed.filter(d => d.followedUpAt).length,
      notFollowedUp: failed.filter(d => !d.followedUpAt).length,
      deliveries: failed,
    });
  } catch (err) { next(err); }
};

export const getRoutePerformance = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { startDate, endDate } = req.query;
    const { start, end } = getDateRange(startDate as string, endDate as string);

    const routes = await prisma.route.findMany({
      include: {
        orders: {
          where: { orderDate: { gte: start, lte: end } },
          include: { delivery: true },
        },
        outlets: {
          select: {
            visits: {
              where: { visitDate: { gte: start, lte: end } },
              select: { id: true },
            },
          },
        },
      },
    });

    const result = routes.map(route => {
      const orders = route.orders;
      const delivered = orders.filter(o => o.delivery?.status === 'DELIVERED').length;
      const totalBoxes = orders.reduce((s, o) => s + o.totalBoxes, 0);
      const totalValue = orders.reduce((s, o) => s + o.totalValue, 0);
      const outletVisits = route.outlets.reduce((s, o) => s + o.visits.length, 0);

      return {
        id: route.id,
        routeCode: route.routeCode,
        name: route.name,
        totalOrders: orders.length,
        delivered,
        failed: orders.filter(o => o.delivery?.status === 'FAILED').length,
        totalBoxes,
        totalValue,
        outletVisits,
        fulfillmentRate: outletVisits > 0 ? ((delivered / outletVisits) * 100).toFixed(1) : '0',
      };
    });

    res.json(result);
  } catch (err) { next(err); }
};

export const getSkuPerformance = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { startDate, endDate } = req.query;
    const { start, end } = getDateRange(startDate as string, endDate as string);

    // How many days the selected range covers (minimum 1) — used to compute daily sales rate.
    // end is always T23:59:59.999Z so the diff is e.g. 10.9999 days for an 11-day range.
    // Math.ceil gives the correct inclusive day count without an extra +1.
    const rangeDays = Math.max(
      1,
      Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)),
    );

    const [items, warehouseStock, spStock] = await Promise.all([
      // Sales data for the selected period
      prisma.orderItem.findMany({
        where: {
          order: {
            orderDate: { gte: start, lte: end },
            status: { notIn: ['DRAFT', 'CANCELLED'] },
          },
        },
        include: {
          product: { include: { brand: true } },
        },
      }),
      // Live warehouse stock grouped by product
      prisma.inventory.groupBy({
        by: ['productId'],
        _sum: { qtyBoxes: true },
      }),
      // Live salesperson van stock grouped by product
      prisma.salespersonStock.groupBy({
        by: ['productId'],
        _sum: { qtyBoxes: true },
      }),
    ]);

    // Build stock maps
    const whStockMap: Record<string, number> = {};
    for (const w of warehouseStock) {
      whStockMap[w.productId] = (whStockMap[w.productId] || 0) + (w._sum.qtyBoxes || 0);
    }
    const spStockMap: Record<string, number> = {};
    for (const s of spStock) {
      spStockMap[s.productId] = (spStockMap[s.productId] || 0) + (s._sum.qtyBoxes || 0);
    }

    // Aggregate sales per product
    const skuMap: Record<string, any> = {};
    items.forEach(item => {
      const key = item.productId;
      if (!skuMap[key]) {
        skuMap[key] = {
          product: item.product,
          totalBoxes: 0,
          totalValue: 0,
          orderCount: 0,
        };
      }
      skuMap[key].totalBoxes += item.qtyBoxes;
      skuMap[key].totalValue += item.totalPrice;
      skuMap[key].orderCount += 1;
    });

    // Attach live stock + derived metrics to each SKU
    const result = Object.values(skuMap).map((sku: any) => {
      const warehouseBoxes  = whStockMap[sku.product.id] || 0;
      const spBoxes         = spStockMap[sku.product.id] || 0;
      const currentStock    = warehouseBoxes + spBoxes;
      const dailySalesRate  = sku.totalBoxes / rangeDays;              // boxes/day over the period
      // Days of stock remaining at the current sales rate (null if no sales)
      const daysOfStock     = dailySalesRate > 0
        ? Math.round(currentStock / dailySalesRate)
        : null;
      // Stock health — fixed thresholds in days, independent of the selected period:
      //   CRITICAL  < 7 days of stock left
      //   LOW       7–14 days
      //   OK        14–30 days
      //   OVERSTOCK > 30 days (or no recent sales)
      let stockStatus: 'CRITICAL' | 'LOW' | 'OK' | 'OVERSTOCK' = 'OK';
      if (daysOfStock === null) {
        stockStatus = 'OVERSTOCK'; // no sales → not at risk
      } else if (daysOfStock < 7) {
        stockStatus = 'CRITICAL';
      } else if (daysOfStock < 14) {
        stockStatus = 'LOW';
      } else if (daysOfStock <= 30) {
        stockStatus = 'OK';
      } else {
        stockStatus = 'OVERSTOCK';
      }

      // Suggested restock: bring stock up to 2× the period's sales (simple replenishment target)
      const suggestedRestock = Math.max(0, sku.totalBoxes * 2 - currentStock);

      return {
        ...sku,
        currentStock,
        warehouseBoxes,
        spBoxes,
        dailySalesRate: parseFloat(dailySalesRate.toFixed(2)),
        daysOfStock,
        stockStatus,
        suggestedRestock: Math.round(suggestedRestock),
        rangeDays,
      };
    }).sort((a: any, b: any) => b.totalBoxes - a.totalBoxes);

    res.json(result);
  } catch (err) { next(err); }
};

export const getMonthlySales = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { year } = req.query;
    const y = parseInt(year as string) || new Date().getFullYear();

    const start = new Date(y, 0, 1);
    const end = new Date(y, 11, 31, 23, 59, 59);

    const orders = await prisma.order.findMany({
      where: {
        orderDate: { gte: start, lte: end },
        status: { notIn: ['DRAFT', 'CANCELLED'] },
      },
      select: { orderDate: true, totalBoxes: true, totalValue: true, status: true },
    });

    const monthly: Record<number, { month: number; boxes: number; value: number; count: number }> = {};
    for (let m = 0; m < 12; m++) {
      monthly[m] = { month: m + 1, boxes: 0, value: 0, count: 0 };
    }

    orders.forEach(o => {
      const m = o.orderDate.getMonth();
      monthly[m].boxes += o.totalBoxes;
      monthly[m].value += o.totalValue;
      monthly[m].count += 1;
    });

    res.json(Object.values(monthly));
  } catch (err) { next(err); }
};

export const getOutletActivityReport = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { startDate, endDate } = req.query;
    const { start, end } = getDateRange(startDate as string, endDate as string);

    const [active, inactive, newOutlets, visitData] = await Promise.all([
      prisma.outlet.count({ where: { status: 'ACTIVE' } }),
      prisma.outlet.count({ where: { status: 'INACTIVE' } }),
      prisma.outlet.count({
        where: { createdAt: { gte: start, lte: end } },
      }),
      prisma.outletVisit.groupBy({
        by: ['outletId'],
        where: { visitDate: { gte: start, lte: end } },
        _count: true,
      }),
    ]);

    res.json({
      activeOutlets: active,
      inactiveOutlets: inactive,
      newOutlets,
      outletsVisited: visitData.length,
      totalVisits: visitData.reduce((s, v) => s + v._count, 0),
    });
  } catch (err) { next(err); }
};

export const getDailyReconciliation = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { date } = req.query;
    const { start, end } = getDateRange(date as string, date as string);

    // Get all salespersons who have deliveries or cash records on this date
    const [deliveries, cashRecords, goodsIssues] = await Promise.all([
      // All deliveries scheduled for this date
      prisma.delivery.findMany({
        where: { scheduledDate: { gte: start, lte: end } },
        include: {
          salesperson: { select: { id: true, name: true, employeeCode: true } },
          order: {
            select: {
              totalBoxes: true,
              totalValue: true,
              status: true,
            },
          },
          items: { select: { deliveredBoxes: true } },
        },
      }),

      // All cash records for this date
      prisma.cashRecord.findMany({
        where: { recordDate: { gte: start, lte: end } },
        include: {
          salesperson: { select: { id: true, name: true, employeeCode: true } },
        },
      }),

      // All goods issues (GINs) approved for this date — stock issued to salespersons
      prisma.goodsIssue.findMany({
        where: {
          status: 'APPROVED',
          createdAt: { gte: start, lte: end },
        },
        include: {
          salesperson: { select: { id: true, name: true, employeeCode: true } },
          items: { select: { qtyBoxes: true } },
        },
      }),
    ]);

    // Build a map keyed by salespersonId
    const salespersonMap: Record<string, {
      salesperson: { id: string; name: string; employeeCode: string };
      // Cash
      cashCollected: number;
      cashDeposited: number;
      cashVariance: number;
      depositRef: string | null;
      isReconciled: boolean;
      reconciledBy: string | null;
      // Stock
      boxesIssued: number;
      boxesOrdered: number;
      boxesDelivered: number;
      boxesUndelivered: number;
      stockVariance: number;
      // Deliveries
      totalDeliveries: number;
      deliveredCount: number;
      partialCount: number;
      failedCount: number;
      pendingCount: number;
    }> = {};

    const ensureEntry = (sp: { id: string; name: string; employeeCode: string }) => {
      if (!salespersonMap[sp.id]) {
        salespersonMap[sp.id] = {
          salesperson: sp,
          cashCollected: 0,
          cashDeposited: 0,
          cashVariance: 0,
          depositRef: null,
          isReconciled: false,
          reconciledBy: null,
          boxesIssued: 0,
          boxesOrdered: 0,
          boxesDelivered: 0,
          boxesUndelivered: 0,
          stockVariance: 0,
          totalDeliveries: 0,
          deliveredCount: 0,
          partialCount: 0,
          failedCount: 0,
          pendingCount: 0,
        };
      }
    };

    // Collect reconciledBy user IDs to resolve names in one query
    const reconciledByIds = cashRecords
      .map(cr => cr.reconciledBy)
      .filter((id): id is string => !!id);
    const reconciledByUsers = reconciledByIds.length > 0
      ? await prisma.user.findMany({
          where: { id: { in: reconciledByIds } },
          select: { id: true, name: true },
        })
      : [];
    const reconciledByMap = Object.fromEntries(reconciledByUsers.map(u => [u.id, u.name]));

    // Aggregate cash records per salesperson
    for (const cr of cashRecords) {
      if (!cr.salesperson) continue;
      ensureEntry(cr.salesperson);
      const entry = salespersonMap[cr.salesperson.id];
      entry.cashCollected += cr.cashCollected;
      entry.cashDeposited += cr.cashDeposited;
      // Use last deposit ref if multiple records
      if (cr.depositRef) entry.depositRef = cr.depositRef;
      if (cr.reconciledAt) {
        entry.isReconciled = true;
        entry.reconciledBy = cr.reconciledBy ? (reconciledByMap[cr.reconciledBy] || cr.reconciledBy) : null;
      }
    }

    // Aggregate deliveries per salesperson
    for (const d of deliveries) {
      if (!d.salesperson) continue;
      ensureEntry(d.salesperson);
      const entry = salespersonMap[d.salesperson.id];
      entry.totalDeliveries += 1;
      entry.boxesOrdered += d.order.totalBoxes;

      const deliveredBoxes = d.items.reduce((s, i) => s + i.deliveredBoxes, 0);
      entry.boxesDelivered += deliveredBoxes;

      if (d.status === 'DELIVERED') entry.deliveredCount += 1;
      else if (d.status === 'PARTIALLY_DELIVERED') entry.partialCount += 1;
      else if (d.status === 'FAILED') entry.failedCount += 1;
      else entry.pendingCount += 1;
    }

    // Aggregate GIN (goods issued) per salesperson
    for (const gi of goodsIssues) {
      if (!gi.salesperson) continue;
      ensureEntry(gi.salesperson);
      const entry = salespersonMap[gi.salesperson.id];
      entry.boxesIssued += gi.items.reduce((s, i) => s + i.qtyBoxes, 0);
    }

    // Compute final variances
    const result = Object.values(salespersonMap).map(entry => {
      entry.cashVariance = entry.cashCollected - entry.cashDeposited;
      // Stock variance: boxes issued vs boxes delivered (unaccounted stock)
      entry.boxesUndelivered = entry.boxesOrdered - entry.boxesDelivered;
      entry.stockVariance = entry.boxesIssued - entry.boxesDelivered;

      return {
        salesperson: entry.salesperson,
        cash: {
          collected: entry.cashCollected,
          deposited: entry.cashDeposited,
          variance: entry.cashVariance,
          depositRef: entry.depositRef,
          isReconciled: entry.isReconciled,
          reconciledBy: entry.reconciledBy,
          status: entry.isReconciled
            ? 'RECONCILED'
            : entry.cashVariance === 0 && entry.cashDeposited > 0
            ? 'BALANCED'
            : entry.cashDeposited > 0
            ? 'VARIANCE'
            : 'PENDING_DEPOSIT',
        },
        stock: {
          boxesIssued: entry.boxesIssued,
          boxesOrdered: entry.boxesOrdered,
          boxesDelivered: entry.boxesDelivered,
          boxesUndelivered: entry.boxesUndelivered,
          stockVariance: entry.stockVariance,
        },
        deliveries: {
          total: entry.totalDeliveries,
          delivered: entry.deliveredCount,
          partial: entry.partialCount,
          failed: entry.failedCount,
          pending: entry.pendingCount,
          fulfillmentRate: entry.totalDeliveries > 0
            ? (((entry.deliveredCount + entry.partialCount) / entry.totalDeliveries) * 100).toFixed(1)
            : '0',
        },
      };
    });

    // Overall daily totals
    const totals = result.reduce(
      (acc, r) => ({
        cashCollected: acc.cashCollected + r.cash.collected,
        cashDeposited: acc.cashDeposited + r.cash.deposited,
        cashVariance: acc.cashVariance + r.cash.variance,
        boxesIssued: acc.boxesIssued + r.stock.boxesIssued,
        boxesDelivered: acc.boxesDelivered + r.stock.boxesDelivered,
        stockVariance: acc.stockVariance + r.stock.stockVariance,
        totalDeliveries: acc.totalDeliveries + r.deliveries.total,
        deliveredCount: acc.deliveredCount + r.deliveries.delivered,
        failedCount: acc.failedCount + r.deliveries.failed,
      }),
      {
        cashCollected: 0, cashDeposited: 0, cashVariance: 0,
        boxesIssued: 0, boxesDelivered: 0, stockVariance: 0,
        totalDeliveries: 0, deliveredCount: 0, failedCount: 0,
      }
    );

    res.json({
      date: date || new Date().toISOString().split('T')[0],
      totals,
      salespersons: result,
    });
  } catch (err) { next(err); }
};

// ── OB Daily Visit Report ───────────────────────────────────────────────────
export const getObVisitReport = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    let orderBookerId = req.query.orderBookerId as string | undefined;
    const dateParam = (req.query.date as string) || new Date().toISOString().slice(0, 10);

    // ORDER_BOOKER always sees only their own data
    if (req.user!.role === 'ORDER_BOOKER') {
      orderBookerId = req.user!.id;
    }

    if (!orderBookerId) {
      throw new AppError('orderBookerId is required', 400);
    }

    const { start, end } = getDateRange(dateParam, dateParam);

    const [visits, orders, obUser] = await Promise.all([
      prisma.outletVisit.findMany({
        where: {
          userId: orderBookerId,
          visitDate: { gte: start, lte: end },
          user: { role: 'ORDER_BOOKER' },
        },
        include: { outlet: { select: { outletCode: true, name: true } } },
        orderBy: { visitDate: 'asc' },
      }),
      prisma.order.findMany({
        where: {
          orderBookerId,
          orderDate: { gte: start, lte: end },
          status: { notIn: ['DRAFT', 'CANCELLED'] },
        },
        include: { outlet: { select: { outletCode: true, name: true } } },
        orderBy: { orderDate: 'asc' },
      }),
      prisma.user.findUnique({
        where: { id: orderBookerId },
        select: { id: true, name: true, employeeCode: true },
      }),
    ]);

    const allVisits = visits.map(v => ({
      outletName: v.outlet?.name ?? '',
      outletCode: v.outlet?.outletCode ?? '',
      visitTime: v.visitDate,
      isProductive: v.isProductive,
    }));

    // Build a set of outlet IDs that have a productive visit on this day
    const productiveOutletIds = new Set(
      visits.filter(v => v.isProductive).map(v => v.outletId)
    );

    const productiveVisits = orders
      .filter(o => productiveOutletIds.has(o.outletId))
      .map(o => ({
        outletName: o.outlet?.name ?? '',
        outletCode: o.outlet?.outletCode ?? '',
        orderNumber: o.orderNumber,
        totalBoxes: o.totalBoxes,
        totalValue: o.totalValue,
      }));

    res.json({ date: dateParam, orderBooker: obUser, allVisits, productiveVisits });
  } catch (err) { next(err); }
};

// ── Unified SP Daily Report (Storekeeper + Accountant combined) ─────────────
// Per salesperson, per product: Issued → Sold → Returned → Remaining + cash
export const getSpDailyReport = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const dateParam = (req.query.date as string) || new Date().toISOString().slice(0, 10);
    const { start, end } = getDateRange(dateParam, dateParam);

    // "end of report date" — used as the upper bound for cumulative queries
    // so remaining reflects the state as of the end of the requested day.
    const { end: endOfDay } = getDateRange(dateParam, dateParam);

    const salespersons = await prisma.user.findMany({
      where: { role: 'SALES_PERSON', isActive: true },
      select: { id: true, name: true, employeeCode: true },
    });

    // 1. GIN items issued ON this day (for the Issued column)
    const ginItems = await prisma.goodsIssueItem.findMany({
      where: { goodsIssue: { status: 'APPROVED', date: { gte: start, lte: end } } },
      include: {
        goodsIssue: { select: { salespersonId: true, ginNumber: true } },
        product: { select: { id: true, name: true, sku: true } },
      },
    });

    // 2. Confirmed return items ON this day (for the Returned column)
    const returnItems = await prisma.stockReturnItem.findMany({
      where: { stockReturn: { status: 'CONFIRMED', reviewedAt: { gte: start, lte: end } } },
      include: {
        stockReturn: { select: { salespersonId: true } },
        product: { select: { id: true, name: true, sku: true } },
      },
    });

    // 3. Delivered boxes ON this day (for the Sold column)
    const deliveryItems = await prisma.deliveryItem.findMany({
      where: {
        delivery: {
          salespersonId: { not: null },
          scheduledDate: { gte: start, lte: end },
          status: { in: ['DELIVERED', 'PARTIALLY_DELIVERED'] },
        },
      },
      include: {
        delivery: { select: { salespersonId: true } },
        orderItem: {
          include: {
            order: { select: { outlet: { select: { outletType: true } } } },
            product: { select: { id: true, name: true, sku: true } },
          },
        },
      },
    });

    // 4. Cash records ON this day
    const cashRecords = await prisma.cashRecord.findMany({
      where: { recordDate: { gte: start, lte: end } },
    });

    // 5. Cumulative GIN items up to and including the report date — for remaining calculation.
    //    This captures all stock ever issued to each salesperson up to this point.
    const allGinItemsToDate = await prisma.goodsIssueItem.findMany({
      where: { goodsIssue: { status: 'APPROVED', date: { lte: endOfDay } } },
      include: {
        goodsIssue: { select: { salespersonId: true } },
        product: { select: { id: true, name: true, sku: true } },
      },
    });

    // 6. Cumulative confirmed returns up to and including the report date.
    const allReturnItemsToDate = await prisma.stockReturnItem.findMany({
      where: { stockReturn: { status: 'CONFIRMED', reviewedAt: { lte: endOfDay } } },
      include: {
        stockReturn: { select: { salespersonId: true } },
        product: { select: { id: true, name: true, sku: true } },
      },
    });

    // 7. Cumulative delivered boxes up to and including the report date.
    const allDeliveryItemsToDate = await prisma.deliveryItem.findMany({
      where: {
        delivery: {
          salespersonId: { not: null },
          scheduledDate: { lte: endOfDay },
          status: { in: ['DELIVERED', 'PARTIALLY_DELIVERED'] },
        },
      },
      include: {
        delivery: { select: { salespersonId: true } },
        orderItem: {
          include: {
            product: { select: { id: true, name: true, sku: true } },
          },
        },
      },
    });

    // Build maps keyed by spId -> productId
    type ProdInfo = { name: string; sku: string; unitPrice: number };
    // Daily maps (for Issued / Sold / Returned columns)
    const issuedMap   = new Map<string, Map<string, ProdInfo & { issued: number }>>();
    const returnedMap = new Map<string, Map<string, number>>();
    const soldMap     = new Map<string, Map<string, ProdInfo & { retailBoxes: number; wholesaleBoxes: number; retailValue: number; wholesaleValue: number }>>();
    const cashMap     = new Map<string, { collected: number; deposited: number; variance: number; isReconciled: boolean }>();
    // Cumulative maps (for Remaining column)
    const cumIssuedMap   = new Map<string, Map<string, number>>();
    const cumReturnedMap = new Map<string, Map<string, number>>();
    const cumSoldMap     = new Map<string, Map<string, number>>();
    // Product info lookup: productId -> { name, sku }
    const productInfo = new Map<string, { name: string; sku: string }>();

    // --- Daily issued ---
    for (const item of ginItems) {
      const spId = item.goodsIssue.salespersonId;
      if (!issuedMap.has(spId)) issuedMap.set(spId, new Map());
      const m = issuedMap.get(spId)!;
      const pid = item.product.id;
      if (!m.has(pid)) m.set(pid, { name: item.product.name, sku: item.product.sku, unitPrice: 0, issued: 0 });
      m.get(pid)!.issued += item.qtyBoxes;
      productInfo.set(pid, { name: item.product.name, sku: item.product.sku });
    }

    // --- Daily returned ---
    for (const item of returnItems) {
      const spId = item.stockReturn.salespersonId;
      if (!returnedMap.has(spId)) returnedMap.set(spId, new Map());
      const m = returnedMap.get(spId)!;
      const pid = item.product.id;
      m.set(pid, (m.get(pid) ?? 0) + (item.confirmedQty ?? 0));
      productInfo.set(pid, { name: item.product.name, sku: item.product.sku });
    }

    // --- Daily sold ---
    for (const di of deliveryItems) {
      const spId = di.delivery.salespersonId;
      if (!spId) continue;
      const orderItem = di.orderItem;
      if (!orderItem?.product) continue;
      const product    = orderItem.product;
      const outletType = (orderItem as any).order?.outlet?.outletType ?? 'RETAIL';
      const isWholesale = outletType === 'WHOLESALE';
      const boxes      = di.deliveredBoxes ?? 0;
      const lineValue  = boxes * orderItem.unitPrice;

      if (!soldMap.has(spId)) soldMap.set(spId, new Map());
      const m   = soldMap.get(spId)!;
      const pid = product.id;
      if (!m.has(pid)) m.set(pid, { name: product.name, sku: product.sku, unitPrice: 0, retailBoxes: 0, wholesaleBoxes: 0, retailValue: 0, wholesaleValue: 0 });
      const row = m.get(pid)!;
      if (isWholesale) {
        row.wholesaleBoxes += boxes;
        row.wholesaleValue += lineValue;
      } else {
        row.retailBoxes += boxes;
        row.retailValue += lineValue;
      }
      productInfo.set(pid, { name: product.name, sku: product.sku });
    }

    // --- Cash ---
    for (const cr of cashRecords) {
      const spId = cr.salespersonId;
      const e = cashMap.get(spId) ?? { collected: 0, deposited: 0, variance: 0, isReconciled: true };
      e.collected += cr.cashCollected;
      e.deposited += cr.cashDeposited;
      e.variance  += cr.variance;
      if (!cr.reconciledAt) e.isReconciled = false;
      cashMap.set(spId, e);
    }

    // --- Cumulative issued ---
    for (const item of allGinItemsToDate) {
      const spId = item.goodsIssue.salespersonId;
      if (!cumIssuedMap.has(spId)) cumIssuedMap.set(spId, new Map());
      const m = cumIssuedMap.get(spId)!;
      const pid = item.product.id;
      m.set(pid, (m.get(pid) ?? 0) + item.qtyBoxes);
      productInfo.set(pid, { name: item.product.name, sku: item.product.sku });
    }

    // --- Cumulative returned ---
    for (const item of allReturnItemsToDate) {
      const spId = item.stockReturn.salespersonId;
      if (!cumReturnedMap.has(spId)) cumReturnedMap.set(spId, new Map());
      const m = cumReturnedMap.get(spId)!;
      const pid = item.product.id;
      m.set(pid, (m.get(pid) ?? 0) + (item.confirmedQty ?? 0));
      productInfo.set(pid, { name: item.product.name, sku: item.product.sku });
    }

    // --- Cumulative sold ---
    for (const di of allDeliveryItemsToDate) {
      const spId = di.delivery.salespersonId;
      if (!spId) continue;
      const orderItem = di.orderItem;
      if (!orderItem?.product) continue;
      const pid   = orderItem.product.id;
      const boxes = di.deliveredBoxes ?? 0;
      if (!cumSoldMap.has(spId)) cumSoldMap.set(spId, new Map());
      const m = cumSoldMap.get(spId)!;
      m.set(pid, (m.get(pid) ?? 0) + boxes);
      productInfo.set(pid, { name: orderItem.product.name, sku: orderItem.product.sku });
    }

    const result = salespersons.map(sp => {
      const spIssued      = issuedMap.get(sp.id);
      const spReturned    = returnedMap.get(sp.id);
      const spSold        = soldMap.get(sp.id);
      const spCumIssued   = cumIssuedMap.get(sp.id);
      const spCumReturned = cumReturnedMap.get(sp.id);
      const spCumSold     = cumSoldMap.get(sp.id);
      const spCash        = cashMap.get(sp.id) ?? { collected: 0, deposited: 0, variance: 0, isReconciled: false };

      if (!spIssued && !spReturned && !spSold && !cashMap.has(sp.id) && !spCumIssued) return null;

      // All product ids this salesperson has ever touched up to this date
      const allPids = new Set([
        ...(spIssued?.keys()      ?? []),
        ...(spReturned?.keys()    ?? []),
        ...(spSold?.keys()        ?? []),
        ...(spCumIssued?.keys()   ?? []),
        ...(spCumReturned?.keys() ?? []),
        ...(spCumSold?.keys()     ?? []),
      ]);

      const products = Array.from(allPids).map(pid => {
        const issued   = spIssued?.get(pid);
        const sold     = spSold?.get(pid);
        const issuedBoxes    = issued?.issued ?? 0;
        const retailBoxes    = sold?.retailBoxes ?? 0;
        const wholesaleBoxes = sold?.wholesaleBoxes ?? 0;
        const soldBoxes      = retailBoxes + wholesaleBoxes;
        const returnedBoxes  = spReturned?.get(pid) ?? 0;
        // Remaining = cumulative issued − cumulative sold − cumulative returned.
        // This is accurate for any date: today's or any historical date.
        const cumIssued   = spCumIssued?.get(pid)   ?? 0;
        const cumReturned = spCumReturned?.get(pid)  ?? 0;
        const cumSold     = spCumSold?.get(pid)      ?? 0;
        const remaining   = Math.max(0, cumIssued - cumSold - cumReturned);
        const retailValue    = sold?.retailValue ?? 0;
        const wholesaleValue = sold?.wholesaleValue ?? 0;
        const totalValue     = retailValue + wholesaleValue;
        const info = productInfo.get(pid);
        const name = sold?.name ?? issued?.name ?? info?.name ?? '';
        const sku  = sold?.sku  ?? issued?.sku  ?? info?.sku  ?? '';
        return {
          productId: pid, productName: name, sku,
          issuedBoxes, soldBoxes, returnedBoxes, remaining,
          retailBoxes, retailValue,
          wholesaleBoxes, wholesaleValue,
          lineValue: totalValue,
        };
      }).filter(p => p.issuedBoxes > 0 || p.soldBoxes > 0 || p.returnedBoxes > 0 || p.remaining > 0)
        .sort((a, b) => a.productName.localeCompare(b.productName));

      return {
        salespersonId: sp.id, salespersonName: sp.name, employeeCode: sp.employeeCode,
        products,
        totalIssued:   products.reduce((s, p) => s + p.issuedBoxes, 0),
        totalSold:     products.reduce((s, p) => s + p.soldBoxes, 0),
        totalReturned: products.reduce((s, p) => s + p.returnedBoxes, 0),
        totalRemaining:products.reduce((s, p) => s + p.remaining, 0),
        totalValue:    products.reduce((s, p) => s + p.lineValue, 0),
        cash: spCash,
      };
    }).filter(Boolean);

    const grandTotal = result.reduce((acc, sp) => ({
      totalIssued:    acc.totalIssued    + (sp?.totalIssued ?? 0),
      totalSold:      acc.totalSold      + (sp?.totalSold ?? 0),
      totalReturned:  acc.totalReturned  + (sp?.totalReturned ?? 0),
      totalRemaining: acc.totalRemaining + (sp?.totalRemaining ?? 0),
      totalValue:     acc.totalValue     + (sp?.totalValue ?? 0),
      cashCollected:  acc.cashCollected  + (sp?.cash.collected ?? 0),
      cashDeposited:  acc.cashDeposited  + (sp?.cash.deposited ?? 0),
      cashVariance:   acc.cashVariance   + (sp?.cash.variance ?? 0),
    }), { totalIssued: 0, totalSold: 0, totalReturned: 0, totalRemaining: 0, totalValue: 0, cashCollected: 0, cashDeposited: 0, cashVariance: 0 });

    res.json({ date: dateParam, salespersons: result, grandTotal });
  } catch (err) { next(err); }
};

// ── Storekeeper Daily Report ────────────────────────────────────────────────
export const getStorekeeperDailyReport = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const dateParam = (req.query.date as string) || new Date().toISOString().slice(0, 10);
    const { start, end } = getDateRange(dateParam, dateParam);

    const [goodsIssues, stockReturns] = await Promise.all([
      prisma.goodsIssue.findMany({
        where: { status: 'APPROVED', date: { gte: start, lte: end } },
        include: {
          salesperson: { select: { id: true, name: true, employeeCode: true } },
          route: { select: { name: true } },
          approvedBy: { select: { name: true } },
          items: {
            include: {
              product: { select: { name: true, sku: true } },
              batch: { select: { batchNumber: true } },
            },
          },
        },
        orderBy: { date: 'asc' },
      }),
      prisma.stockReturn.findMany({
        where: { status: 'CONFIRMED', reviewedAt: { gte: start, lte: end } },
        include: {
          salesperson: { select: { id: true, name: true, employeeCode: true } },
          reviewedBy: { select: { name: true } },
          items: {
            include: {
              product: { select: { name: true, sku: true } },
            },
          },
        },
        orderBy: { reviewedAt: 'asc' },
      }),
    ]);

    res.json({
      date: dateParam,
      goodsIssues: goodsIssues.map(gi => ({
        id: gi.id,
        ginNumber: gi.ginNumber,
        date: gi.date,
        salespersonId: gi.salespersonId,
        salesperson: gi.salesperson,
        route: gi.route,
        approvedBy: gi.approvedBy,
        storekeeperNote: gi.storekeeperNote,
        items: gi.items.map(i => ({
          productName: i.product.name,
          sku: i.product.sku,
          batchNumber: i.batch.batchNumber,
          qtyBoxes: i.qtyBoxes,
        })),
        totalBoxes: gi.items.reduce((s, i) => s + i.qtyBoxes, 0),
      })),
      stockReturns: stockReturns.map(sr => ({
        id: sr.id,
        returnNumber: sr.returnNumber,
        reviewedAt: sr.reviewedAt,
        salespersonId: sr.salespersonId,
        salesperson: sr.salesperson,
        reviewedBy: sr.reviewedBy,
        storekeeperNote: sr.storekeeperNote,
        items: sr.items.map(i => ({
          productName: i.product.name,
          sku: i.product.sku,
          requestedQty: i.requestedQty,
          confirmedQty: i.confirmedQty,
        })),
      })),
    });
  } catch (err) { next(err); }
};

// ── Accountant Daily Report ─────────────────────────────────────────────────
export const getAccountantDailyReport = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const dateParam = (req.query.date as string) || new Date().toISOString().slice(0, 10);
    const { start, end } = getDateRange(dateParam, dateParam);

    // Fetch all salespersons
    const salespersons = await prisma.user.findMany({
      where: { role: 'SALES_PERSON', isActive: true },
      select: { id: true, name: true, employeeCode: true },
    });

    // Fetch all GIN items for the day, grouped by salesperson + product
    const ginItems = await prisma.goodsIssueItem.findMany({
      where: {
        goodsIssue: {
          status: 'APPROVED',
          date: { gte: start, lte: end },
        },
      },
      include: {
        goodsIssue: { select: { salespersonId: true } },
        product: { select: { id: true, name: true, sku: true } },
      },
    });

    // Fetch all confirmed stock return items for the day, grouped by salesperson + product
    const returnItems = await prisma.stockReturnItem.findMany({
      where: {
        stockReturn: {
          status: 'CONFIRMED',
          reviewedAt: { gte: start, lte: end },
        },
      },
      include: {
        stockReturn: { select: { salespersonId: true } },
        product: { select: { id: true, name: true, sku: true } },
      },
    });

    // Fetch actual delivered boxes from DeliveryItems for the day
    const deliveryItems = await prisma.deliveryItem.findMany({
      where: {
        delivery: {
          salespersonId: { not: null },
          scheduledDate: { gte: start, lte: end },
          status: { in: ['DELIVERED', 'PARTIALLY_DELIVERED'] },
        },
      },
      include: {
        delivery: { select: { salespersonId: true } },
        orderItem: {
          include: {
            order: { select: { outlet: { select: { outletType: true } } } },
            product: { select: { id: true, name: true, sku: true } },
          },
        },
      },
    });

    // Build delivered map: spId -> productId -> { name, sku, retailBoxes, retailValue, wholesaleBoxes, wholesaleValue }
    const deliveredMap = new Map<string, Map<string, {
      name: string; sku: string;
      retailBoxes: number; retailValue: number;
      wholesaleBoxes: number; wholesaleValue: number;
    }>>();
    for (const di of deliveryItems) {
      const spId = di.delivery.salespersonId;
      if (!spId) continue;
      const orderItem = di.orderItem;
      if (!orderItem?.product) continue;
      const product     = orderItem.product;
      const outletType  = (orderItem as any).order?.outlet?.outletType ?? 'RETAIL';
      const isWholesale = outletType === 'WHOLESALE';
      const boxes       = di.deliveredBoxes ?? 0;
      const lineValue   = boxes * orderItem.unitPrice;

      if (!deliveredMap.has(spId)) deliveredMap.set(spId, new Map());
      const spMap = deliveredMap.get(spId)!;
      const pid = product.id;
      if (!spMap.has(pid)) {
        spMap.set(pid, { name: product.name, sku: product.sku, retailBoxes: 0, retailValue: 0, wholesaleBoxes: 0, wholesaleValue: 0 });
      }
      const row = spMap.get(pid)!;
      if (isWholesale) {
        row.wholesaleBoxes += boxes;
        row.wholesaleValue += lineValue;
      } else {
        row.retailBoxes += boxes;
        row.retailValue += lineValue;
      }
    }

    // Fetch cash records for the day
    const cashRecords = await prisma.cashRecord.findMany({
      where: { recordDate: { gte: start, lte: end } },
      include: { salesperson: { select: { id: true } } },
    });

    // Build maps: spId -> productId -> { issued, returned }
    const issuedMap = new Map<string, Map<string, { name: string; sku: string; issued: number }>>();
    for (const item of ginItems) {
      const spId = item.goodsIssue.salespersonId;
      if (!issuedMap.has(spId)) issuedMap.set(spId, new Map());
      const spMap = issuedMap.get(spId)!;
      const pid = item.product.id;
      if (!spMap.has(pid)) {
        spMap.set(pid, {
          name: item.product.name,
          sku: item.product.sku,
          issued: 0,
        });
      }
      spMap.get(pid)!.issued += item.qtyBoxes;
    }

    const returnedMap = new Map<string, Map<string, number>>();
    for (const item of returnItems) {
      const spId = item.stockReturn.salespersonId;
      if (!returnedMap.has(spId)) returnedMap.set(spId, new Map());
      const spMap = returnedMap.get(spId)!;
      const pid = item.product.id;
      spMap.set(pid, (spMap.get(pid) ?? 0) + (item.confirmedQty ?? 0));
    }

    const cashMap = new Map<string, { collected: number; deposited: number; variance: number; isReconciled: boolean }>();
    for (const cr of cashRecords) {
      const spId = cr.salespersonId;
      const existing = cashMap.get(spId) ?? { collected: 0, deposited: 0, variance: 0, isReconciled: true };
      existing.collected += cr.cashCollected;
      existing.deposited += cr.cashDeposited;
      existing.variance += cr.variance;
      if (!cr.reconciledAt) existing.isReconciled = false;
      cashMap.set(spId, existing);
    }

    // Build per-salesperson result — only include SPs with activity
    const result = salespersons
      .map(sp => {
        const spIssued = issuedMap.get(sp.id);
        const spReturned = returnedMap.get(sp.id);
        const spDelivered = deliveredMap.get(sp.id);
        const spCash = cashMap.get(sp.id) ?? { collected: 0, deposited: 0, variance: 0, isReconciled: false };

        if (!spIssued && !spReturned && !spDelivered && !cashMap.has(sp.id)) return null;

        // Union of all product IDs across issued, returned, and delivered
        const allProductIds = new Set([
          ...(spIssued?.keys() ?? []),
          ...(spReturned?.keys() ?? []),
          ...(spDelivered?.keys() ?? []),
        ]);

        const products = Array.from(allProductIds).map(pid => {
          const issued      = spIssued?.get(pid);
          const delivered   = spDelivered?.get(pid);
          const returnedQty = spReturned?.get(pid) ?? 0;
          const issuedQty   = issued?.issued ?? 0;
          const retailBoxes    = delivered?.retailBoxes ?? 0;
          const wholesaleBoxes = delivered?.wholesaleBoxes ?? 0;
          const soldBoxes      = retailBoxes + wholesaleBoxes;
          const retailValue    = delivered?.retailValue ?? 0;
          const wholesaleValue = delivered?.wholesaleValue ?? 0;
          const productName = delivered?.name ?? issued?.name ?? '';
          const sku         = delivered?.sku  ?? issued?.sku  ?? '';
          return {
            productId: pid,
            productName,
            sku,
            issuedBoxes:     issuedQty,
            returnedBoxes:   returnedQty,
            soldBoxes,
            retailBoxes,     retailValue,
            wholesaleBoxes,  wholesaleValue,
            lineValue:       retailValue + wholesaleValue,
          };
        }).sort((a, b) => a.productName.localeCompare(b.productName));

        const totalIssued = products.reduce((s, p) => s + p.issuedBoxes, 0);
        const totalReturned = products.reduce((s, p) => s + p.returnedBoxes, 0);
        const totalSold = products.reduce((s, p) => s + p.soldBoxes, 0);
        const totalValue = products.reduce((s, p) => s + p.lineValue, 0);

        return {
          salespersonId: sp.id,
          salespersonName: sp.name,
          employeeCode: sp.employeeCode,
          products,
          totalIssued,
          totalReturned,
          totalSold,
          totalValue,
          cash: spCash,
        };
      })
      .filter(Boolean);

    const grandTotal = result.reduce(
      (acc, sp) => ({
        totalIssued: acc.totalIssued + (sp?.totalIssued ?? 0),
        totalReturned: acc.totalReturned + (sp?.totalReturned ?? 0),
        totalSold: acc.totalSold + (sp?.totalSold ?? 0),
        totalValue: acc.totalValue + (sp?.totalValue ?? 0),
        cashCollected: acc.cashCollected + (sp?.cash.collected ?? 0),
        cashDeposited: acc.cashDeposited + (sp?.cash.deposited ?? 0),
        cashVariance: acc.cashVariance + (sp?.cash.variance ?? 0),
      }),
      { totalIssued: 0, totalReturned: 0, totalSold: 0, totalValue: 0, cashCollected: 0, cashDeposited: 0, cashVariance: 0 }
    );

    res.json({ date: dateParam, salespersons: result, grandTotal });
  } catch (err) { next(err); }
};

// ── Admin Combined Daily Report ─────────────────────────────────────────────
export const getAdminDailyReport = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const dateParam = (req.query.date as string) || new Date().toISOString().slice(0, 10);
    const { start, end } = getDateRange(dateParam, dateParam);

    // Fetch all order bookers
    const orderBookers = await prisma.user.findMany({
      where: { role: 'ORDER_BOOKER', isActive: true },
      select: { id: true, name: true, employeeCode: true },
    });

    // Reuse logic inline — build storekeeper + accountant data in parallel
    const [storekeepersReport, accountantReport, obVisits, obOrders] = await Promise.all([
      // Storekeeper data
      (async () => {
        const [goodsIssues, stockReturns] = await Promise.all([
          prisma.goodsIssue.findMany({
            where: { status: 'APPROVED', date: { gte: start, lte: end } },
            include: {
              salesperson: { select: { id: true, name: true, employeeCode: true } },
              route: { select: { name: true } },
              approvedBy: { select: { name: true } },
              items: { include: { product: { select: { name: true, sku: true } }, batch: { select: { batchNumber: true } } } },
            },
            orderBy: { date: 'asc' },
          }),
          prisma.stockReturn.findMany({
            where: { status: 'CONFIRMED', reviewedAt: { gte: start, lte: end } },
            include: {
              salesperson: { select: { id: true, name: true, employeeCode: true } },
              items: { include: { product: { select: { name: true, sku: true } } } },
            },
            orderBy: { reviewedAt: 'asc' },
          }),
        ]);
        return {
          goodsIssues: goodsIssues.map(gi => ({
            ginNumber: gi.ginNumber, date: gi.date,
            salespersonId: gi.salespersonId,
            salesperson: gi.salesperson, route: gi.route,
            items: gi.items.map(i => ({ productName: i.product.name, sku: i.product.sku, batchNumber: i.batch.batchNumber, qtyBoxes: i.qtyBoxes })),
            totalBoxes: gi.items.reduce((s, i) => s + i.qtyBoxes, 0),
          })),
          stockReturns: stockReturns.map(sr => ({
            returnNumber: sr.returnNumber, reviewedAt: sr.reviewedAt,
            salespersonId: sr.salespersonId,
            salesperson: sr.salesperson,
            items: sr.items.map(i => ({ productName: i.product.name, sku: i.product.sku, requestedQty: i.requestedQty, confirmedQty: i.confirmedQty })),
          })),
        };
      })(),
      // Accountant data: re-use the same logic as getAccountantDailyReport
      (async () => {
        const fakeReq = { ...req, query: { ...req.query, date: dateParam } } as any;
        let captured: any = null;
        const fakeRes = { json: (d: any) => { captured = d; } } as any;
        // Use a local next that re-throws so errors bubble to the outer catch
        // instead of leaking to Express and causing a double-response.
        await getAccountantDailyReport(fakeReq, fakeRes, (err) => { if (err) throw err; });
        return captured;
      })(),
      // OB visits
      prisma.outletVisit.findMany({
        where: { visitDate: { gte: start, lte: end }, user: { role: 'ORDER_BOOKER' } },
        include: { outlet: { select: { outletCode: true, name: true } }, user: { select: { id: true } } },
        orderBy: { visitDate: 'asc' },
      }),
      // OB orders
      prisma.order.findMany({
        where: { orderDate: { gte: start, lte: end }, status: { notIn: ['DRAFT', 'CANCELLED'] }, orderBooker: { role: 'ORDER_BOOKER' } },
        include: { outlet: { select: { outletCode: true, name: true } }, orderBooker: { select: { id: true } } },
        orderBy: { orderDate: 'asc' },
      }),
    ]);

    // Build OB reports per order booker
    const obReports = orderBookers.map(ob => {
      const visits = obVisits.filter(v => v.user.id === ob.id);
      const orders = obOrders.filter(o => o.orderBooker.id === ob.id);
      const productiveOutletIds = new Set(visits.filter(v => v.isProductive).map(v => v.outletId));
      return {
        orderBooker: ob,
        allVisits: visits.map(v => ({ outletName: v.outlet?.name ?? '', outletCode: v.outlet?.outletCode ?? '', visitTime: v.visitDate, isProductive: v.isProductive })),
        productiveVisits: orders.filter(o => productiveOutletIds.has(o.outletId)).map(o => ({
          outletName: o.outlet?.name ?? '', outletCode: o.outlet?.outletCode ?? '',
          orderNumber: o.orderNumber, totalBoxes: o.totalBoxes, totalValue: o.totalValue,
        })),
      };
    }).filter(ob => ob.allVisits.length > 0 || ob.productiveVisits.length > 0);

    res.json({ date: dateParam, storekeepersReport, accountantReport, obReports });
  } catch (err) { next(err); }
};

// Live SP performance snapshot — accountant/admin/GM polls this for real-time view
export const getLiveSalespersonStatus = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { salespersonId } = req.query;

    // SP sees only themselves
    const spId = req.user!.role === 'SALES_PERSON'
      ? req.user!.id
      : salespersonId as string | undefined;

    const { dayStart, dayEnd } = getLocalDayRange();

    // If a specific SP is requested, return single snapshot; else return all SPs
    const where: any = { isActive: true, role: 'SALES_PERSON' };
    if (spId) where.id = spId;

    const salespersons = await prisma.user.findMany({
      where,
      select: { id: true, name: true, employeeCode: true, routeId: true },
    });

    const snapshots = await Promise.all(salespersons.map(async (sp) => {
      const [deliveries, cashRecords] = await Promise.all([
        prisma.delivery.findMany({
          where: { salespersonId: sp.id, scheduledDate: { gte: dayStart, lte: dayEnd } },
          include: { order: { select: { totalBoxes: true, totalValue: true } }, items: true },
        }),
        // Use findMany so all records for the day are summed — a salesperson may
        // have multiple CashRecord rows when they make more than one deposit.
        prisma.cashRecord.findMany({
          where: { salespersonId: sp.id, recordDate: { gte: dayStart, lte: dayEnd } },
        }),
      ]);

      const totalDeliveries    = deliveries.length;
      const delivered          = deliveries.filter(d => d.status === 'DELIVERED').length;
      const partial            = deliveries.filter(d => d.status === 'PARTIALLY_DELIVERED').length;
      const failed             = deliveries.filter(d => d.status === 'FAILED').length;
      const pending            = deliveries.filter(d => ['PENDING', 'IN_TRANSIT'].includes(d.status)).length;

      const boxesOrdered       = deliveries.reduce((s, d) => s + d.order.totalBoxes, 0);
      const boxesDelivered     = deliveries
        .filter(d => ['DELIVERED', 'PARTIALLY_DELIVERED'].includes(d.status))
        .reduce((s, d) => {
          const sum = d.items.reduce((a, i) => a + i.deliveredBoxes, 0);
          return s + (sum > 0 ? sum : d.order.totalBoxes);
        }, 0);

      // Aggregate across all of today's records
      const cashCollected = cashRecords.reduce((s, r) => s + r.cashCollected, 0);
      const cashDeposited = cashRecords.reduce((s, r) => s + r.cashDeposited, 0);
      const cashVariance  = cashCollected - cashDeposited;
      // Fully reconciled only when every record for the day has been reconciled
      const allReconciled = cashRecords.length > 0 && cashRecords.every(r => !!r.reconciledAt);
      const fulfillmentRate    = totalDeliveries > 0
        ? (((delivered + partial) / totalDeliveries) * 100).toFixed(1)
        : '0';

      return {
        salesperson: { id: sp.id, name: sp.name, employeeCode: sp.employeeCode },
        deliveries: { total: totalDeliveries, delivered, partial, failed, pending, fulfillmentRate },
        stock: {
          boxesOrdered,
          boxesDelivered,
        },
        cash: {
          collected:    cashCollected,
          deposited:    cashDeposited,
          variance:     cashVariance,
          isReconciled: allReconciled,
          status:       allReconciled ? 'RECONCILED'
                          : cashVariance === 0 && cashDeposited > 0 ? 'BALANCED'
                          : cashDeposited > 0 ? 'VARIANCE' : 'PENDING_DEPOSIT',
        },
      };
    }));

    res.json(spId ? snapshots[0] || null : snapshots);
  } catch (err) { next(err); }
};

// Dashboard for salespersons to view their assigned stock by storekeeper
export const getSalespersonStockDashboard = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    // Only salespersons can access their own stock dashboard
    if (req.user!.role !== 'SALES_PERSON') {
      throw new AppError('This endpoint is only accessible to salespersons', 403);
    }

    const salespersonId = req.user!.id;
    const { dayStart, dayEnd } = getLocalDayRange();

    // Get all approved GINs assigned to this salesperson
    const approvedGins = await prisma.goodsIssue.findMany({
      where: {
        salespersonId,
        status: 'APPROVED',
      },
      include: {
        items: {
          include: {
            product: { select: { id: true, sku: true, name: true, flavor: true, brand: { select: { name: true } } } },
            batch: { select: { id: true, batchNumber: true, expiryDate: true, qualityStatus: true } },
          },
        },
        route: { select: { id: true, name: true } },
        approvedBy: { select: { name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    // Get deliveries for today to track stock usage
    const todayDeliveries = await prisma.delivery.findMany({
      where: {
        salespersonId,
        scheduledDate: { gte: dayStart, lte: dayEnd },
      },
      include: {
        items: {
          include: {
            orderItem: {
              include: {
                product: { select: { id: true, sku: true, name: true } },
              },
            },
          },
        },
        order: { select: { orderNumber: true, outlet: { select: { name: true } } } },
      },
    });

    // Calculate stock summary per product+batch
    const stockByProductBatch: Record<
      string,
      {
        productId: string;
        sku: string;
        name: string;
        flavor: string | null;
        brand: string;
        batchId: string;
        batchNumber: string;
        expiryDate: Date | null;
        qualityStatus: string;
        qtyAssigned: number;
        qtyDelivered: number;
        qtyRemaining: number;
        ginIds: string[];
      }
    > = {};

    // Aggregate assigned stock from GINs
    for (const gin of approvedGins) {
      for (const item of gin.items) {
        const key = `${item.productId}_${item.batchId}`;
        if (!stockByProductBatch[key]) {
          stockByProductBatch[key] = {
            productId: item.product.id,
            sku: item.product.sku,
            name: item.product.name,
            flavor: item.product.flavor || null,
            brand: item.product.brand.name,
            batchId: item.batch.id,
            batchNumber: item.batch.batchNumber,
            expiryDate: item.batch.expiryDate,
            qualityStatus: item.batch.qualityStatus,
            qtyAssigned: 0,
            qtyDelivered: 0,
            qtyRemaining: 0,
            ginIds: [],
          };
        }
        stockByProductBatch[key].qtyAssigned += item.qtyBoxes;
        if (!stockByProductBatch[key].ginIds.includes(gin.id)) {
          stockByProductBatch[key].ginIds.push(gin.id);
        }
      }
    }

    // Deduct delivered stock from today's deliveries
    for (const delivery of todayDeliveries) {
      if (['DELIVERED', 'PARTIALLY_DELIVERED'].includes(delivery.status)) {
        for (const item of delivery.items) {
          const productId = item.orderItem.product.id;
          // Note: We don't have batch info from DeliveryItem, so we match by product only
          // This is a limitation of the current schema
          for (const key in stockByProductBatch) {
            if (stockByProductBatch[key].productId === productId) {
              stockByProductBatch[key].qtyDelivered += item.deliveredBoxes;
            }
          }
        }
      }
    }

    // Calculate remaining stock
    for (const key in stockByProductBatch) {
      const stock = stockByProductBatch[key];
      stock.qtyRemaining = stock.qtyAssigned - stock.qtyDelivered;
    }

    // Sort by expiry date (earliest first)
    const sortedStock = Object.values(stockByProductBatch).sort((a, b) => {
      if (!a.expiryDate || !b.expiryDate) return 0;
      return new Date(a.expiryDate).getTime() - new Date(b.expiryDate).getTime();
    });

    // Calculate summary
    const summary = {
      totalAssignedBoxes: Object.values(stockByProductBatch).reduce((s, item) => s + item.qtyAssigned, 0),
      totalDeliveredBoxes: Object.values(stockByProductBatch).reduce((s, item) => s + item.qtyDelivered, 0),
      totalRemainingBoxes: Object.values(stockByProductBatch).reduce((s, item) => s + item.qtyRemaining, 0),
      expiredItems: Object.values(stockByProductBatch).filter(
        item => item.expiryDate && new Date(item.expiryDate) < new Date()
      ).length,
      expiringInSevenDays: Object.values(stockByProductBatch).filter(item => {
        if (!item.expiryDate) return false;
        const expiryTime = new Date(item.expiryDate).getTime();
        const sevenDaysFromNow = new Date().getTime() + 7 * 24 * 60 * 60 * 1000;
        return expiryTime <= sevenDaysFromNow && expiryTime > new Date().getTime();
      }).length,
      totalGinsReceived: approvedGins.length,
    };

    res.json({
      summary,
      stock: sortedStock,
      recentGins: approvedGins.slice(0, 5).map(gin => ({
        id: gin.id,
        ginNumber: gin.ginNumber,
        createdAt: gin.createdAt,
        route: gin.route.name,
        approvedBy: gin.approvedBy?.name,
        itemCount: gin.items.length,
        totalBoxes: gin.items.reduce((s, i) => s + i.qtyBoxes, 0),
      })),
    });
  } catch (err) { next(err); }
};
