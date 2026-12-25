import { Response, NextFunction } from 'express';
import { OutletStatus, OutletType } from '@prisma/client';
import { prisma } from '../../config/database';
import { AppError } from '../../middleware/errorHandler';
import { AuthRequest } from '../../middleware/auth.middleware';
import { resolveUnitPrice } from '../../utils/pricingHelper';
import { createAuditLog, generateNumber, getLocalDayRange } from '../../utils/auditHelper';

// ─── Proximity + name-similarity duplicate check ──────────────────────────────
// Called before creating any outlet. If another outlet exists within 100 m AND
// has a similar name (after stripping punctuation / case), registration is blocked.
// This catches the common fraud pattern: different contact person + different phone
// but the same physical shop re-registered a few metres away.

/** Haversine distance in metres between two GPS points. */
function haversineMetres(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6_371_000; // Earth radius in metres
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Normalize an outlet name for fuzzy comparison: lowercase, strip non-alphanumeric, collapse spaces. */
function normalizeName(name: string): string {
  return name
    .toLowerCase()
    // keep ASCII letters/digits, Latin-extended (accents), and the full Ethiopic block (U+1200–U+137F)
    .replace(/[^a-z0-9\u00C0-\u024F\u1E00-\u1EFF\u1200-\u137F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** True when two normalized names are considered the same outlet name.
 *  Covers: exact match, one being a prefix of the other (≥ 60 % of length), or
 *  Levenshtein distance ≤ 2 on short names / ≤ 3 on longer ones.
 */
function namesSimilar(a: string, b: string): boolean {
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (na === nb) return true;
  // prefix / contains check — only when both names are at least 4 chars to avoid
  // short strings falsely matching as substrings of longer unrelated names
  if (na.length >= 4 && nb.length >= 4 && (na.includes(nb) || nb.includes(na))) return true;
  // Simple Levenshtein for edit-distance similarity
  const maxLen = Math.max(na.length, nb.length);
  if (maxLen === 0) return true;
  const threshold = maxLen <= 6 ? 2 : 3;
  // Build Levenshtein matrix
  const dp: number[][] = Array.from({ length: na.length + 1 }, (_, i) =>
    Array.from({ length: nb.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0))
  );
  for (let i = 1; i <= na.length; i++) {
    for (let j = 1; j <= nb.length; j++) {
      dp[i][j] =
        na[i - 1] === nb[j - 1]
          ? dp[i - 1][j - 1]
          : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[na.length][nb.length] <= threshold;
}

/** Proximity check result — null means no nearby duplicate found. */
interface ProximityMatch {
  outletName: string;
  outletCode: string;
  distanceMetres: number;
}

/**
 * Returns the closest conflicting outlet if one is within 100 m with a similar name,
 * or null if the registration is clear to proceed.
 * Skips the check entirely when GPS is not provided.
 */
async function findProximityDuplicate(
  newName: string,
  newLat: number | null | undefined,
  newLng: number | null | undefined,
): Promise<ProximityMatch | null> {
  if (newLat == null || newLng == null) return null;

  // Rough bounding box (~0.001° ≈ 111 m) — queries a small slice, not the full table
  const delta = 0.001;
  const nearby = await prisma.outlet.findMany({
    where: {
      gpsLat: { gte: newLat - delta, lte: newLat + delta },
      gpsLng: { gte: newLng - delta, lte: newLng + delta },
    },
    select: { id: true, name: true, outletCode: true, gpsLat: true, gpsLng: true },
  });

  let closest: ProximityMatch | null = null;
  for (const outlet of nearby) {
    if (outlet.gpsLat == null || outlet.gpsLng == null) continue;
    const dist = haversineMetres(newLat, newLng, outlet.gpsLat, outlet.gpsLng);
    if (dist <= 100 && namesSimilar(newName, outlet.name)) {
      if (!closest || dist < closest.distanceMetres) {
        closest = { outletName: outlet.name, outletCode: outlet.outletCode, distanceMetres: Math.round(dist) };
      }
    }
  }
  return closest;
}
// ─────────────────────────────────────────────────────────────────────────────

export const getOutlets = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { routeId, status, search, page = '1', limit = '50' } = req.query;
    const skip = (parseInt(page as string) - 1) * parseInt(limit as string);
    const where: any = {};

    // SP/OB see only outlets on their assigned routes — but when a search term is
    // provided, allow cross-route lookup so phone search can find any outlet
    // (e.g. to avoid duplicate registrations). The route filter uses an AND
    // clause so it does not silently zero-out the OR search conditions.
    let assignedRouteIds: string[] | undefined;
    if (req.user!.role === 'SALES_PERSON' || req.user!.role === 'ORDER_BOOKER') {
      const now = new Date();
      const todayDay = ['SUN','MON','TUE','WED','THU','FRI','SAT'][now.getDay()];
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
        select: { routeId: true },
      });
      assignedRouteIds = assignments.map(a => a.routeId);

      // Fall back to User.routeId if no active assignments
      if (assignedRouteIds.length === 0) {
        const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { routeId: true } });
        if (user?.routeId) assignedRouteIds = [user.routeId];
      }
    }

    // Only apply the route scope when there is NO free-text search active.
    // A search is cross-route by design (e.g. finding an existing shop by phone).
    if (!search && assignedRouteIds && assignedRouteIds.length > 0) {
      where.routeId = { in: assignedRouteIds };
    }

    if (routeId) where.routeId = routeId;
    if (status) where.status = status;
    if (search) {
      where.OR = [
        { name:       { contains: search as string, mode: 'insensitive' } },
        { outletCode: { contains: search as string, mode: 'insensitive' } },
        { ownerName:  { contains: search as string, mode: 'insensitive' } },
        { phone:      { contains: search as string, mode: 'insensitive' } },
        { landmark:   { contains: search as string, mode: 'insensitive' } },
      ];
    }

    const [outlets, total] = await Promise.all([
      prisma.outlet.findMany({
        where, skip, take: parseInt(limit as string),
        include: {
          route: { select: { name: true, territory: { select: { name: true } } } },
          shelfItems: { include: { product: { select: { sku: true, name: true } } } },
          _count: { select: { orders: true, visits: true } },
        },
        orderBy: { name: 'asc' },
      }),
      prisma.outlet.count({ where }),
    ]);

    res.json({ data: outlets, total, page: parseInt(page as string), limit: parseInt(limit as string) });
  } catch (err) { next(err); }
};

export const getOutletById = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const outlet = await prisma.outlet.findUnique({
      where: { id: req.params.id },
      include: {
        route: { include: { territory: true } },
        shelfItems: { include: { product: { include: { skuConfig: true } } } },
        orders: {
          take: 10,
          orderBy: { orderDate: 'desc' },
          include: {
            items: { include: { product: { select: { sku: true, name: true } } } },
            delivery: { select: { status: true } },
          },
        },
        visits: {
          take: 10,
          orderBy: { visitDate: 'desc' },
          include: { user: { select: { name: true, role: true } } },
        },
      },
    });
    if (!outlet) throw new AppError('Outlet not found', 404);
    res.json(outlet);
  } catch (err) { next(err); }
};

export const createOutlet = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const {
      name, ownerName, phone, address, landmark,
      gpsLat, gpsLng, routeId, outletType,
    } = req.body;

    if (!name || !ownerName || !phone || !routeId) {
      throw new AppError('name, ownerName, phone, and routeId are required', 400);
    }

    // Reject duplicate phone numbers before entering the transaction
    const existingByPhone = await prisma.outlet.findFirst({ where: { phone } });
    if (existingByPhone) {
      throw new AppError(
        `Phone number "${phone}" is already registered to outlet ${existingByPhone.outletCode} (${existingByPhone.name}). This outlet is already in the system.`,
        409
      );
    }

    // Proximity + name-similarity check — warn + confirm flow
    // If bypassProximityCheck is true the user already confirmed on the frontend
    const { bypassProximityCheck } = req.body;
    if (!bypassProximityCheck) {
      const match = await findProximityDuplicate(name, gpsLat as number | undefined, gpsLng as number | undefined);
      if (match) {
        return res.status(409).json({
          proximityWarning: true,
          canOverride: true,
          error: `A very similar outlet "${match.outletName}" (${match.outletCode}) already exists ${match.distanceMetres} metres from this GPS location. Is this a different shop?`,
          conflictingOutlet: { name: match.outletName, code: match.outletCode, distanceMetres: match.distanceMetres },
        });
      }
    }

    // All code generation + outlet creation runs inside one transaction so that
    // the landmark nextSeq claim and the outlet row are never partially committed.
    const outlet = await prisma.$transaction(async (tx) => {
      let outletCode: string;

      if (landmark) {
        const lm = await tx.landmark.findFirst({
          where: { name: { equals: landmark, mode: 'insensitive' }, isActive: true },
        });
        if (lm) {
          // Atomically claim the next sequence number for this landmark
          const updated = await tx.landmark.update({
            where: { id: lm.id },
            data: { nextSeq: { increment: 1 } },
          });
          const seq = String(updated.nextSeq - 1).padStart(4, '0');
          outletCode = `${lm.code}-${seq}`;
        } else {
          throw new AppError(
            `Landmark "${landmark}" not found. Create it via POST /landmarks first.`,
            400
          );
        }
      } else {
        const count = await tx.outlet.count();
        outletCode = generateNumber('OUT', count);
      }

      return tx.outlet.create({
        data: {
          outletCode, name, ownerName, phone,
          address, landmark, gpsLat, gpsLng,
          routeId,
          sequence: await tx.outlet.count({ where: { routeId } }) + 1,
          outletType: (outletType as OutletType) || 'RETAIL',
          status: 'NEW',
        },
        include: { route: { select: { name: true } } },
      });
    });

    await createAuditLog({
      entityType: 'Outlet', entityId: outlet.id, action: 'CREATE',
      newValues: { outletCode: outlet.outletCode, name, routeId },
      userId: req.user!.id,
    });

    res.status(201).json(outlet);
  } catch (err) { next(err); }
};

export const updateOutlet = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const old = await prisma.outlet.findUnique({ where: { id: req.params.id } });
    if (!old) throw new AppError('Outlet not found', 404);

    // Strip classification if accidentally sent (field removed)
    const { classification, location, isVerified, verifiedAt, ...safeBody } = req.body;

    // If the caller is explicitly verifying, set the flag and timestamp
    const verifyFields = isVerified === true
      ? { isVerified: true, verifiedAt: new Date() }
      : isVerified === false
        ? { isVerified: false, verifiedAt: null }
        : {};

    const outlet = await prisma.outlet.update({
      where: { id: req.params.id },
      data: { ...safeBody, ...verifyFields },
    });

    await createAuditLog({
      entityType: 'Outlet', entityId: req.params.id, action: 'UPDATE',
      oldValues: old, newValues: { ...safeBody, ...verifyFields }, userId: req.user!.id,
    });

    res.json(outlet);
  } catch (err) { next(err); }
};

// Update shelf items (stock visible at outlet during visit)
export const updateShelfItems = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { items } = req.body; // [{ productId, shelfCount, expiryDate }]
    if (!items?.length) throw new AppError('items array is required', 400);

    const outletId = req.params.id;
    const outlet = await prisma.outlet.findUnique({ where: { id: outletId } });
    if (!outlet) throw new AppError('Outlet not found', 404);

    const results = await prisma.$transaction(
      items.map((item: { productId: string; shelfCount: number; expiryDate?: string; notOrderedReason?: string }) =>
        prisma.outletShelfItem.upsert({
          where: { outletId_productId: { outletId, productId: item.productId } },
          create: {
            outletId, productId: item.productId,
            shelfCount: item.shelfCount,
            expiryDate: item.expiryDate ? new Date(item.expiryDate) : null,
            notOrderedReason: item.notOrderedReason ?? null,
          },
          update: {
            shelfCount: item.shelfCount,
            ...(item.expiryDate ? { expiryDate: new Date(item.expiryDate) } : {}),
            notOrderedReason: item.notOrderedReason ?? null,
          },
        })
      )
    );

    res.json({ message: 'Shelf items updated', items: results });
  } catch (err) { next(err); }
};

export const recordVisit = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { isProductive, notes, notOrderedReason } = req.body;
    const { dayStart, dayEnd } = getLocalDayRange();

    // Deduplicate: only one visit per outlet per user per day. If a visit already
    // exists for today, upgrade it (a later productive marking flips it productive)
    // instead of inserting a second row, so "Outlets Visited" doesn't double-count.
    const existingVisit = await prisma.outletVisit.findFirst({
      where: {
        outletId: req.params.id,
        userId: req.user!.id,
        visitDate: { gte: dayStart, lte: dayEnd },
      },
    });

    const visit = !existingVisit
      ? await prisma.outletVisit.create({
          data: {
            outletId: req.params.id,
            userId: req.user!.id,
            isProductive: isProductive || false,
            notes,
          },
        })
      : await prisma.outletVisit.update({
          where: { id: existingVisit.id },
          data: {
            isProductive: existingVisit.isProductive || !!isProductive,
            notes: notes ?? existingVisit.notes,
          },
        });

    await prisma.outlet.update({
      where: { id: req.params.id },
      data: {
        lastVisitDate: new Date(),
        ...(notOrderedReason !== undefined ? { notOrderedReason: notOrderedReason || null } : {}),
      },
    });

    res.status(201).json(visit);
  } catch (err) { next(err); }
};

export const deleteOutlet = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const outlet = await prisma.outlet.findUnique({
      where: { id: req.params.id },
      include: { _count: { select: { orders: true } } },
    });
    if (!outlet) throw new AppError('Outlet not found', 404);

    // Protect data integrity — refuse delete if there are linked orders
    if (outlet._count.orders > 0) {
      throw new AppError(
        `Cannot delete outlet "${outlet.name}" because it has ${outlet._count.orders} order(s) linked to it. ` +
        `Set the outlet status to INACTIVE or SUSPENDED instead.`,
        409
      );
    }

    await prisma.$transaction([
      // Remove shelf items first (FK dependency)
      prisma.outletShelfItem.deleteMany({ where: { outletId: req.params.id } }),
      // Remove visit records
      prisma.outletVisit.deleteMany({ where: { outletId: req.params.id } }),
      // Delete the outlet itself
      prisma.outlet.delete({ where: { id: req.params.id } }),
    ]);

    await createAuditLog({
      entityType: 'Outlet', entityId: req.params.id, action: 'DELETE',
      oldValues: { outletCode: outlet.outletCode, name: outlet.name },
      userId: req.user!.id,
    });

    res.json({ message: `Outlet "${outlet.name}" deleted successfully` });
  } catch (err) { next(err); }
};

// Register new outlet AND take an order in one request
// Body: { outlet: {...}, order: { items, deliveryDate, notes } }
export const registerAndOrder = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { outlet: outletData, order: orderData } = req.body;

    if (!outletData?.name || !outletData?.ownerName || !outletData?.phone || !outletData?.routeId) {
      throw new AppError('outlet.name, outlet.ownerName, outlet.phone, and outlet.routeId are required', 400);
    }

    // Reject duplicate phone numbers before entering the transaction
    const existingByPhone = await prisma.outlet.findFirst({ where: { phone: outletData.phone } });
    if (existingByPhone) {
      throw new AppError(
        `Phone number "${outletData.phone}" is already registered to outlet ${existingByPhone.outletCode} (${existingByPhone.name}). This outlet is already in the system.`,
        409
      );
    }

    // Proximity + name-similarity check — warn + confirm flow
    // If bypassProximityCheck is true the user already confirmed on the frontend
    const bypassProximityCheck = outletData.bypassProximityCheck;
    if (!bypassProximityCheck) {
      const match = await findProximityDuplicate(outletData.name, outletData.gpsLat, outletData.gpsLng);
      if (match) {
        return res.status(409).json({
          proximityWarning: true,
          canOverride: true,
          error: `A very similar outlet "${match.outletName}" (${match.outletCode}) already exists ${match.distanceMetres} metres from this GPS location. Is this a different shop?`,
          conflictingOutlet: { name: match.outletName, code: match.outletCode, distanceMetres: match.distanceMetres },
        });
      }
    }

    // Generate outlet code inside the transaction to prevent race conditions.
    // The landmark lookup + nextSeq claim + outlet creation are all atomic.
    const result = await prisma.$transaction(async (tx) => {
      // ── Outlet code generation ──────────────────────────────────────────
      let outletCode: string;
      if (outletData.landmark) {
        const lm = await tx.landmark.findFirst({
          where: { name: { equals: outletData.landmark, mode: 'insensitive' }, isActive: true },
        });
        if (lm) {
          const updated = await tx.landmark.update({
            where: { id: lm.id },
            data: { nextSeq: { increment: 1 } },
          });
          const seq = String(updated.nextSeq - 1).padStart(4, '0');
          outletCode = `${lm.code}-${seq}`;
        } else {
          throw new AppError(
            `Landmark "${outletData.landmark}" not found. Create it via POST /landmarks first.`,
            400
          );
        }
      } else {
        const count = await tx.outlet.count();
        outletCode = generateNumber('OUT', count);
      }

      // ── Create outlet ───────────────────────────────────────────────────
      const outlet = await tx.outlet.create({
        data: {
          outletCode,
          name:      outletData.name,
          ownerName: outletData.ownerName,
          phone:     outletData.phone,
          address:   outletData.address,
          landmark:  outletData.landmark,
          gpsLat:    outletData.gpsLat,
          gpsLng:    outletData.gpsLng,
          routeId:   outletData.routeId,
          sequence:  await tx.outlet.count({ where: { routeId: outletData.routeId } }) + 1,
          outletType: (outletData.outletType as OutletType) || 'RETAIL',
          status:    'NEW' as OutletStatus,
        },
      });

      // Record visit
      await tx.outletVisit.create({
        data: {
          outletId:    outlet.id,
          userId:      req.user!.id,
          isProductive: !!orderData?.items?.length,
          notes:       'Outlet registered on first visit',
        },
      });

      let order = null;

      // Optionally create order in the same request
      if (orderData?.items?.length) {
        const enrichedItems = await Promise.all(
          orderData.items.map(async (item: { productId: string; qtyBoxes: number }) => {
            const product = await tx.product.findUnique({
              where: { id: item.productId }, include: { skuConfig: true },
            });
            if (!product?.skuConfig) throw new AppError(`No SKU config for product ${item.productId}`, 400);
            const unitPrice = await resolveUnitPrice(item.productId, outlet.outletType, tx);
            return {
              productId:  item.productId,
              qtyBoxes:   item.qtyBoxes,
              qtyPieces:  0,
              unitPrice,
              totalPrice: unitPrice * item.qtyBoxes,
            };
          }),
        );

        const totalBoxes = enrichedItems.reduce((s: number, i: any) => s + i.qtyBoxes, 0);
        const totalValue = enrichedItems.reduce((s: number, i: any) => s + i.totalPrice, 0);

        const orderCount  = await tx.order.count();
        const orderNumber = generateNumber('ORD', orderCount);

        order = await tx.order.create({
          data: {
            orderNumber,
            outletId:     outlet.id,
            orderBookerId: req.user!.id,
            routeId:      outletData.routeId,
            deliveryDate: orderData.deliveryDate ? new Date(orderData.deliveryDate) : undefined,
            notes:        orderData.notes,
            status:       'SUBMITTED',
            totalBoxes,
            totalValue,
            items: { create: enrichedItems },
            statusLogs: {
              create: {
                toStatus: 'SUBMITTED',
                userId:   req.user!.id,
                notes:    'Order created on outlet registration',
              },
            },
          },
          include: {
            items: { include: { product: { select: { sku: true, name: true } } } },
          },
        });

        await tx.outlet.update({
          where: { id: outlet.id },
          data: { lastOrderDate: new Date(), status: 'ACTIVE' },
        });
      }

      return { outlet, order };
    });

    await createAuditLog({
      entityType: 'Outlet', entityId: result.outlet.id, action: 'CREATE',
      newValues: { outletCode: result.outlet.outletCode, name: outletData.name },
      userId: req.user!.id,
    });

    res.status(201).json(result);
  } catch (err) { next(err); }
};

// ─────────────────────────────────────────────────────────────────────────────
// EXPORT REGISTERED SHOPS — full detail
// GET /outlets/export?fromDate=&toDate=&routeId=&spId=
//
// Returns all outlets (optionally filtered) with:
//   - Outlet details (code, name, owner, phone, type, status, route, landmark)
//   - Registrar: SP/OB who created the first visit on this outlet
//   - Visit summary: totalVisits, productiveVisits, productiveRate,
//     firstVisitDate, lastVisitedBy, avgDaysBetweenVisits
//   - Order breakdown: delivered, failed, pending counts + fulfillmentRate
//   - Order value: totalOrderValue, avgOrderValue, avgBoxesPerOrder
//   - Activity health: daysSinceLastOrder, daysSinceLastVisit, outletAgeDays
//   - Price tier derived from outletType (WHOLESALE → WHOLESALE, rest → RETAIL)
// ─────────────────────────────────────────────────────────────────────────────
export const getOutletsExport = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { fromDate, toDate, routeId, spId, outletType, status } = req.query;

    const where: any = {};
    if (routeId)    where.routeId    = routeId    as string;
    if (outletType) where.outletType = outletType as string;
    if (status)     where.status     = status     as string;

    // Date range filter applies to createdAt (registration date)
    if (fromDate || toDate) {
      where.createdAt = {};
      if (fromDate) where.createdAt.gte = new Date(fromDate as string);
      if (toDate) {
        const end = new Date(toDate as string);
        end.setHours(23, 59, 59, 999);
        where.createdAt.lte = end;
      }
    }

    // If filtering by SP, only return outlets where that SP registered a visit
    if (spId) {
      where.visits = { some: { userId: spId as string } };
    }

    const outlets = await prisma.outlet.findMany({
      where,
      include: {
        route: { select: { name: true, territory: { select: { name: true } } } },
        // Most recent shelf item with a not-ordered reason
        shelfItems: {
          where: { notOrderedReason: { not: null } },
          select: { notOrderedReason: true, updatedAt: true },
          orderBy: { updatedAt: 'desc' },
          take: 1,
        },
        // First visit (registrar) + last visit (lastVisitedBy) — just two rows per outlet
        visits: {
          orderBy: { visitDate: 'asc' },
          take: 1,
          include: { user: { select: { name: true, employeeCode: true, role: true } } },
        },
        // All orders — needed for product aggregation, failure reason, and status breakdown
        orders: {
          include: {
            items: {
              include: {
                product: { select: { name: true, sku: true } },
              },
            },
            delivery: {
              select: { failureReason: true, status: true, deliveredAt: true },
            },
          },
          orderBy: { orderDate: 'desc' },
        },
        _count: { select: { orders: true } },
      },
      orderBy: [{ route: { name: 'asc' } }, { name: 'asc' }],
    });

    // ── Collect outlet IDs for grouped visit queries ──────────────────────
    const outletIds = outlets.map(o => o.id);

    // Visit aggregates per outlet: total count, productive count,
    // first visit date, last visit date, last visitor name+role
    const [visitCounts, productiveVisitCounts, firstVisits, lastVisits] = await Promise.all([
      // Count total visits per outlet
      prisma.outletVisit.groupBy({
        by: ['outletId'],
        where: { outletId: { in: outletIds } },
        _count: { id: true },
      }),
      // Count only productive visits per outlet
      prisma.outletVisit.groupBy({
        by: ['outletId'],
        where: { outletId: { in: outletIds }, isProductive: true },
        _count: { id: true },
      }),
      // Earliest visit per outlet (for firstVisitDate + avgDays calculation)
      prisma.outletVisit.findMany({
        where: { outletId: { in: outletIds } },
        select: { outletId: true, visitDate: true },
        orderBy: { visitDate: 'asc' },
        distinct: ['outletId'],
      }),
      // Most recent visit per outlet (for lastVisitedBy)
      prisma.outletVisit.findMany({
        where: { outletId: { in: outletIds } },
        select: {
          outletId: true,
          visitDate: true,
          user: { select: { name: true, role: true } },
        },
        orderBy: { visitDate: 'desc' },
        distinct: ['outletId'],
      }),
    ]);

    // Build lookup maps
    const visitCountMap      = new Map(visitCounts.map(v => [v.outletId, v._count.id]));
    const productiveCountMap = new Map(productiveVisitCounts.map(v => [v.outletId, v._count.id]));
    const firstVisitMap      = new Map(firstVisits.map(v => [v.outletId, v.visitDate]));
    const lastVisitMap       = new Map(lastVisits.map(v => [v.outletId, v]));

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Build flat rows for Excel
    const rows = outlets.map((outlet) => {
      const registrar = outlet.visits[0]?.user;

      const orderReason =
        outlet.notOrderedReason ||
        outlet.shelfItems[0]?.notOrderedReason ||
        '';

      // ── Products ordered (deduplicated by SKU) ────────────────────────
      const productTotals = new Map<string, { name: string; sku: string; totalBoxes: number }>();
      for (const order of outlet.orders) {
        for (const item of order.items) {
          const key = item.product.sku;
          const existing = productTotals.get(key);
          if (existing) {
            existing.totalBoxes += item.qtyBoxes;
          } else {
            productTotals.set(key, { name: item.product.name, sku: item.product.sku, totalBoxes: item.qtyBoxes });
          }
        }
      }
      const productsOrdered = Array.from(productTotals.values())
        .map(p => `${p.name} (${p.sku}) x${p.totalBoxes}`)
        .join(', ');

      // Most recent delivery failure reason
      let failureReason = '';
      for (const order of outlet.orders) {
        if (order.delivery?.failureReason) { failureReason = order.delivery.failureReason; break; }
      }

      // Google Maps link
      const mapsLink =
        outlet.gpsLat != null && outlet.gpsLng != null
          ? `https://www.google.com/maps?q=${outlet.gpsLat},${outlet.gpsLng}`
          : '';

      // ── Order status breakdown ────────────────────────────────────────
      const PENDING_STATUSES = ['DRAFT', 'SUBMITTED', 'CONFIRMED', 'APPROVED', 'READY_FOR_DELIVERY', 'DISPATCHED'];
      let ordersDelivered = 0, ordersFailed = 0, ordersPending = 0;
      let totalOrderValue = 0, totalOrderBoxes = 0;
      for (const order of outlet.orders) {
        totalOrderValue  += order.totalValue;
        totalOrderBoxes  += order.totalBoxes;
        if (order.status === 'DELIVERED' || order.status === 'PARTIALLY_DELIVERED') ordersDelivered++;
        else if (order.status === 'FAILED' || order.status === 'CANCELLED') ordersFailed++;
        else if (PENDING_STATUSES.includes(order.status)) ordersPending++;
      }
      const totalOrders     = outlet._count.orders;
      const fulfillmentRate = totalOrders > 0
        ? `${((ordersDelivered / totalOrders) * 100).toFixed(1)}%`
        : '0%';
      const avgOrderValue   = totalOrders > 0 ? (totalOrderValue  / totalOrders).toFixed(2) : '0';
      const avgBoxesPerOrder = totalOrders > 0 ? (totalOrderBoxes / totalOrders).toFixed(1) : '0';

      // Price tier: WHOLESALE outlets get WHOLESALE tier; all others use RETAIL tier
      const priceTier = outlet.outletType === 'WHOLESALE' ? 'WHOLESALE' : 'RETAIL';

      // ── Visit aggregates ──────────────────────────────────────────────
      const vc = visitCountMap.get(outlet.id);
      const totalVisits      = vc ?? 0;
      const productiveVisits = productiveCountMap.get(outlet.id) ?? 0;
      const productiveRate   = totalVisits > 0
        ? `${((productiveVisits / totalVisits) * 100).toFixed(1)}%`
        : '0%';

      const firstVisitDate = firstVisitMap.get(outlet.id);
      const lastVisitEntry = lastVisitMap.get(outlet.id);
      const lastVisitedBy  = lastVisitEntry?.user
        ? `${lastVisitEntry.user.name} (${lastVisitEntry.user.role})`
        : '';

      // avgDaysBetweenVisits: (last − first) / (count − 1), only when ≥ 3 visits
      let avgDaysBetweenVisits: string = 'N/A';
      if (totalVisits >= 3 && firstVisitDate && lastVisitEntry?.visitDate) {
        const spanMs  = lastVisitEntry.visitDate.getTime() - firstVisitDate.getTime();
        const spanDays = spanMs / (1000 * 60 * 60 * 24);
        avgDaysBetweenVisits = (spanDays / (totalVisits - 1)).toFixed(1);
      }

      // ── Activity health ───────────────────────────────────────────────
      const daysSinceLastOrder = outlet.lastOrderDate
        ? Math.floor((today.getTime() - outlet.lastOrderDate.getTime()) / (1000 * 60 * 60 * 24))
        : null;
      const daysSinceLastVisit = outlet.lastVisitDate
        ? Math.floor((today.getTime() - outlet.lastVisitDate.getTime()) / (1000 * 60 * 60 * 24))
        : null;
      const outletAgeDays = Math.floor(
        (today.getTime() - outlet.createdAt.getTime()) / (1000 * 60 * 60 * 24)
      );

      return {
        // ── Identity ───────────────────────────────────────────────────
        outletCode:           outlet.outletCode,
        name:                 outlet.name,
        ownerName:            outlet.ownerName,
        phone:                outlet.phone,
        outletType:           outlet.outletType,
        priceTier,
        status:               outlet.status,
        route:                outlet.route?.name ?? '',
        territory:            outlet.route?.territory?.name ?? '',
        landmark:             outlet.landmark ?? '',
        address:              outlet.address ?? '',
        gpsLat:               outlet.gpsLat ?? '',
        gpsLng:               outlet.gpsLng ?? '',
        mapsLink,
        // ── Registration ───────────────────────────────────────────────
        registeredBy:         registrar ? `${registrar.name} (${registrar.employeeCode}) - ${registrar.role}` : '',
        registeredAt:         outlet.createdAt.toISOString().slice(0, 10),
        // ── Visit summary ──────────────────────────────────────────────
        totalVisits,
        productiveVisits,
        productiveRate,
        firstVisitDate:       firstVisitDate ? firstVisitDate.toISOString().slice(0, 10) : '',
        lastVisitedBy,
        avgDaysBetweenVisits,
        // ── Order detail ───────────────────────────────────────────────
        totalOrders,
        ordersDelivered,
        ordersFailed,
        ordersPending,
        fulfillmentRate,
        totalOrderValue:      totalOrderValue.toFixed(2),
        avgOrderValue,
        avgBoxesPerOrder,
        productsOrdered,
        orderReason,
        failureReason,
        // ── Activity health ────────────────────────────────────────────
        lastOrderDate:        outlet.lastOrderDate ? outlet.lastOrderDate.toISOString().slice(0, 10) : '',
        lastVisitDate:        outlet.lastVisitDate ? outlet.lastVisitDate.toISOString().slice(0, 10) : '',
        daysSinceLastOrder:   daysSinceLastOrder !== null ? daysSinceLastOrder : '',
        daysSinceLastVisit:   daysSinceLastVisit !== null ? daysSinceLastVisit : '',
        outletAgeDays,
      };
    });

    res.json({ data: rows, total: rows.length });
  } catch (err) { next(err); }
};

// ─────────────────────────────────────────────────────────────────────────────
// BULK IMPORT OUTLETS FROM EXCEL
// POST /outlets/import
//
// Body: {
//   outlets: [{
//     name, ownerName, phone, outletType?,
//     gpsLat?, gpsLng?, landmark, routeId
//   }]
// }
//
// - Processes each row independently — one failure does not stop the rest
// - Skips duplicate phone numbers (returns them in skipped array)
// - Creates landmark automatically if it does not exist
// - Returns { created, skipped, failed, results[] }
// ─────────────────────────────────────────────────────────────────────────────
export const importOutlets = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { outlets } = req.body as {
      outlets: {
        name: string;
        ownerName: string;
        phone: string;
        outletType?: string;
        gpsLat?: number;
        gpsLng?: number;
        landmark: string;
        routeId: string;
      }[];
    };

    if (!Array.isArray(outlets) || outlets.length === 0) {
      throw new AppError('outlets array is required and must not be empty', 400);
    }

    if (outlets.length > 500) {
      throw new AppError('Maximum 500 outlets per import batch', 400);
    }

    // Validate routeId values exist
    const uniqueRouteIds = [...new Set(outlets.map(o => o.routeId).filter(Boolean))];
    const existingRoutes = await prisma.route.findMany({
      where: { id: { in: uniqueRouteIds } },
      select: { id: true, name: true },
    });
    const validRouteIds = new Set(existingRoutes.map(r => r.id));

    // ── Ensure all landmarks exist — create missing ones ─────────────────
    const uniqueLandmarks = [...new Set(outlets.map(o => o.landmark?.trim()).filter(Boolean))];
    for (const lmName of uniqueLandmarks) {
      const exists = await prisma.landmark.findFirst({
        where: { name: { equals: lmName, mode: 'insensitive' }, isActive: true },
      });
      if (!exists) {
        // Auto-generate code (same logic as createLandmark)
        const letters = lmName.replace(/[^a-zA-Z]/g, '').toUpperCase();
        let code = '';
        for (const len of [2, 3, 4]) {
          const candidate = letters.slice(0, len);
          if (!candidate) break;
          const taken = await prisma.landmark.findFirst({ where: { code: candidate } });
          if (!taken) { code = candidate; break; }
        }
        if (!code) {
          const base = letters.slice(0, 2) || 'LM';
          for (let i = 1; i <= 99; i++) {
            const candidate = `${base}${i}`.slice(0, 4);
            const taken = await prisma.landmark.findFirst({ where: { code: candidate } });
            if (!taken) { code = candidate; break; }
          }
        }
        if (code) {
          try {
            await prisma.landmark.create({ data: { name: lmName.trim(), code } });
          } catch {
            // Already created by a concurrent request — safe to ignore
          }
        }
      }
    }

    // ── Process each outlet row independently ────────────────────────────
    const results: {
      row: number;
      status: 'created' | 'skipped' | 'failed';
      outletCode?: string;
      name: string;
      reason?: string;
    }[] = [];

    for (let i = 0; i < outlets.length; i++) {
      const row = outlets[i];
      const rowNum = i + 1;

      try {
        // Basic validation
        if (!row.name?.trim()) {
          results.push({ row: rowNum, status: 'failed', name: row.name || '?', reason: 'Shop name is required' });
          continue;
        }
        if (!row.ownerName?.trim()) {
          results.push({ row: rowNum, status: 'failed', name: row.name, reason: 'Owner name is required' });
          continue;
        }
        if (!row.phone?.trim()) {
          results.push({ row: rowNum, status: 'failed', name: row.name, reason: 'Phone number is required' });
          continue;
        }
        if (!row.routeId || !validRouteIds.has(row.routeId)) {
          results.push({ row: rowNum, status: 'failed', name: row.name, reason: 'Invalid or missing route' });
          continue;
        }
        if (!row.landmark?.trim()) {
          results.push({ row: rowNum, status: 'failed', name: row.name, reason: 'Landmark is required' });
          continue;
        }

        // Duplicate phone check
        const existing = await prisma.outlet.findFirst({ where: { phone: row.phone.trim() } });
        if (existing) {
          results.push({
            row: rowNum, status: 'skipped', name: row.name,
            reason: `Phone ${row.phone} already registered to ${existing.outletCode} (${existing.name})`,
          });
          continue;
        }

        // Normalize outlet type
        const normalizedType = row.outletType?.toUpperCase().trim();
        const validTypes: OutletType[] = ['SUPERMARKET', 'MINIMARKET', 'WHOLESALE', 'RETAIL'];
        const outletType: OutletType = validTypes.includes(normalizedType as OutletType)
          ? (normalizedType as OutletType)
          : 'RETAIL';

        // Create outlet inside transaction (landmark code generation is atomic)
        const outlet = await prisma.$transaction(async (tx) => {
          const lm = await tx.landmark.findFirst({
            where: { name: { equals: row.landmark.trim(), mode: 'insensitive' }, isActive: true },
          });

          let outletCode: string;
          if (lm) {
            const updated = await tx.landmark.update({
              where: { id: lm.id },
              data: { nextSeq: { increment: 1 } },
            });
            const seq = String(updated.nextSeq - 1).padStart(4, '0');
            outletCode = `${lm.code}-${seq}`;
          } else {
            const count = await tx.outlet.count();
            outletCode = generateNumber('OUT', count);
          }

          return tx.outlet.create({
            data: {
              outletCode,
              name:      row.name.trim(),
              ownerName: row.ownerName.trim(),
              phone:     row.phone.trim(),
              landmark:  row.landmark.trim(),
              gpsLat:    row.gpsLat ?? null,
              gpsLng:    row.gpsLng ?? null,
              routeId:   row.routeId,
              outletType,
              status:    'NEW' as OutletStatus,
            },
          });
        });

        await createAuditLog({
          entityType: 'Outlet', entityId: outlet.id, action: 'CREATE',
          newValues: { outletCode: outlet.outletCode, name: outlet.name, source: 'IMPORT' },
          userId: req.user!.id,
        });

        results.push({ row: rowNum, status: 'created', outletCode: outlet.outletCode, name: outlet.name });

      } catch (err: any) {
        results.push({
          row: rowNum, status: 'failed', name: row.name || '?',
          reason: err?.message || 'Unexpected error',
        });
      }
    }

    const created = results.filter(r => r.status === 'created').length;
    const skipped = results.filter(r => r.status === 'skipped').length;
    const failed  = results.filter(r => r.status === 'failed').length;

    res.status(201).json({ created, skipped, failed, results });
  } catch (err) { next(err); }
};
