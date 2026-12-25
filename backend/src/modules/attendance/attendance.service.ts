import { prisma } from '../../config/database';
import { getLocalDayRange } from '../../utils/auditHelper';

export interface SkuSold {
  productName: string;
  sku: string;
  qtyBoxes: number;
}

export interface VisitGap {
  outletId: string;
  outletName: string;
  outletCode: string;
  isProductive?: boolean;
  arrivedAt: Date;
  gapFromPreviousMs: number | null;
  cashCollected?: number;
  skus?: SkuSold[];
}

export interface AttendanceRecord {
  userId: string;
  name: string;
  employeeCode: string;
  role: string;
  attendanceIn: Date | null;
  attendanceOut: Date | null;
  totalVisits: number;
  dailyCash?: number;
  visitGaps: VisitGap[];
}

export interface AttendanceDayResult {
  date: string;           // YYYY-MM-DD local date
  records: AttendanceRecord[];
}

export const getAttendance = async (params: {
  date?: string;
  userId?: string;
  role?: 'SALES_PERSON' | 'ORDER_BOOKER' | 'ALL';
}): Promise<AttendanceRecord[]> => {
  const { date, userId, role = 'ALL' } = params;

  const refDate = date ? new Date(`${date}T12:00:00.000Z`) : new Date();
  const { dayStart, dayEnd } = getLocalDayRange(refDate);

  const results: AttendanceRecord[] = [];

  // ── ORDER_BOOKER path ────────────────────────────────────────────────────
  if (role === 'ORDER_BOOKER' || role === 'ALL') {
    const orderWhere: any = {
      orderDate: { gte: dayStart, lte: dayEnd },
      orderBooker: { role: 'ORDER_BOOKER' },
    };
    if (userId) orderWhere.orderBookerId = userId;

    const orders = await prisma.order.findMany({
      where: orderWhere,
      select: {
        id: true,
        orderDate: true,
        orderBookerId: true,
        outletId: true,
        outlet: { select: { id: true, name: true, outletCode: true } },
        orderBooker: { select: { id: true, name: true, employeeCode: true, role: true } },
        items: {
          select: {
            qtyBoxes: true,
            product: { select: { name: true, sku: true } },
          },
        },
      },
      orderBy: { orderDate: 'asc' },
    });

    const byBooker = new Map<string, typeof orders>();
    for (const order of orders) {
      if (order.orderBooker.role !== 'ORDER_BOOKER') continue;
      const existing = byBooker.get(order.orderBookerId) ?? [];
      existing.push(order);
      byBooker.set(order.orderBookerId, existing);
    }

    for (const [, bookerOrders] of byBooker) {
      const user = bookerOrders[0].orderBooker;
      const sorted = bookerOrders;

      const visitGaps: VisitGap[] = sorted.map((order, index) => {
        const prev = index > 0 ? sorted[index - 1] : null;
        const gapFromPreviousMs = prev
          ? order.orderDate.getTime() - prev.orderDate.getTime()
          : null;
        const skus: SkuSold[] = order.items.map((item) => ({
          productName: item.product.name,
          sku: item.product.sku,
          qtyBoxes: item.qtyBoxes,
        }));
        return {
          outletId: order.outlet.id,
          outletName: order.outlet.name,
          outletCode: order.outlet.outletCode ?? '',
          arrivedAt: order.orderDate,
          gapFromPreviousMs,
          skus: skus.length > 0 ? skus : undefined,
        };
      });

      const distinctOutlets = new Set(sorted.map(o => o.outletId));

      results.push({
        userId: user.id,
        name: user.name,
        employeeCode: user.employeeCode ?? '',
        role: user.role,
        attendanceIn: sorted[0].orderDate,
        attendanceOut: sorted[sorted.length - 1].orderDate,
        totalVisits: distinctOutlets.size,
        visitGaps,
      });
    }
  }

  const addedUserIds = new Set(results.map(r => r.userId));

  // ── SALES_PERSON path ────────────────────────────────────────────────────
  if (role === 'SALES_PERSON' || role === 'ALL') {
    const visitWhere: any = {
      visitDate: { gte: dayStart, lte: dayEnd },
    };
    if (userId) visitWhere.userId = userId;

    const visits = await prisma.outletVisit.findMany({
      where: visitWhere,
      select: {
        id: true,
        visitDate: true,
        userId: true,
        outletId: true,
        isProductive: true,
        outlet: { select: { id: true, name: true, outletCode: true } },
        user: { select: { id: true, name: true, employeeCode: true, role: true } },
      },
      orderBy: { visitDate: 'asc' },
    });

    const bySalesperson = new Map<string, typeof visits>();
    for (const visit of visits) {
      if (visit.user.role === 'ORDER_BOOKER') continue;
      if (addedUserIds.has(visit.userId)) continue;
      const existing = bySalesperson.get(visit.userId) ?? [];
      existing.push(visit);
      bySalesperson.set(visit.userId, existing);
    }

    for (const [, spVisits] of bySalesperson) {
      const user = spVisits[0].user;
      const sorted = spVisits;

      const cashRecord = await prisma.cashRecord.findFirst({
        where: {
          salespersonId: user.id,
          recordDate: { gte: dayStart, lte: dayEnd },
        },
        select: { cashCollected: true },
      });

      const dayOrders = await prisma.order.findMany({
        where: {
          outletId: { in: spVisits.filter(v => v.isProductive).map(v => v.outletId) },
          salespersonId: user.id,
          orderDate: { gte: dayStart, lte: dayEnd },
        },
        select: {
          outletId: true,
          items: {
            select: {
              qtyBoxes: true,
              product: { select: { name: true, sku: true } },
            },
          },
        },
      });

      const outletSkuMap = new Map<string, SkuSold[]>();
      for (const order of dayOrders) {
        const existing = outletSkuMap.get(order.outletId) ?? [];
        for (const item of order.items) {
          const idx = existing.findIndex(s => s.sku === item.product.sku);
          if (idx >= 0) {
            existing[idx].qtyBoxes += item.qtyBoxes;
          } else {
            existing.push({ productName: item.product.name, sku: item.product.sku, qtyBoxes: item.qtyBoxes });
          }
        }
        outletSkuMap.set(order.outletId, existing);
      }

      const visitGaps: VisitGap[] = sorted.map((visit, index) => {
        const prev = index > 0 ? sorted[index - 1] : null;
        const gapFromPreviousMs = prev
          ? visit.visitDate.getTime() - prev.visitDate.getTime()
          : null;
        return {
          outletId: visit.outlet.id,
          outletName: visit.outlet.name,
          outletCode: visit.outlet.outletCode ?? '',
          isProductive: visit.isProductive,
          arrivedAt: visit.visitDate,
          gapFromPreviousMs,
          skus: visit.isProductive ? outletSkuMap.get(visit.outletId) : undefined,
        };
      });

      results.push({
        userId: user.id,
        name: user.name,
        employeeCode: user.employeeCode ?? '',
        role: user.role,
        attendanceIn: sorted[0].visitDate,
        attendanceOut: sorted[sorted.length - 1].visitDate,
        totalVisits: sorted.length,
        dailyCash: cashRecord?.cashCollected ?? undefined,
        visitGaps,
      });
    }
  }

  results.sort((a, b) => {
    if (a.role !== b.role) return a.role.localeCompare(b.role);
    return a.name.localeCompare(b.name);
  });

  return results;
};

// ─────────────────────────────────────────────────────────────────────────────
// Multi-day attendance: iterate each calendar day in [startDate, endDate]
// and return one AttendanceDayResult per day that has at least one record.
// Days with no activity are skipped (empty records array omitted).
// ─────────────────────────────────────────────────────────────────────────────
export const getAttendanceRange = async (params: {
  startDate: string;   // YYYY-MM-DD
  endDate:   string;   // YYYY-MM-DD
  userId?:   string;
  role?:     'SALES_PERSON' | 'ORDER_BOOKER' | 'ALL';
}): Promise<AttendanceDayResult[]> => {
  const { startDate, endDate, userId, role = 'ALL' } = params;

  // Build an array of YYYY-MM-DD strings for each day in the range (max 90 days)
  const start = new Date(`${startDate}T12:00:00.000Z`);
  const end   = new Date(`${endDate}T12:00:00.000Z`);
  const days: string[] = [];
  const cursor = new Date(start);
  while (cursor <= end && days.length < 90) {
    days.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  const results: AttendanceDayResult[] = [];
  for (const day of days) {
    const records = await getAttendance({ date: day, userId, role });
    if (records.length > 0) {
      results.push({ date: day, records });
    }
  }

  return results;
};

