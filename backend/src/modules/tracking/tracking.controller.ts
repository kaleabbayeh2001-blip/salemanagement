import { Response, NextFunction } from 'express';
import { prisma } from '../../config/database';
import { AppError } from '../../middleware/errorHandler';
import { AuthRequest } from '../../middleware/auth.middleware';

// POST /api/tracking/location
// Sales person pings their current position
export const postLocation = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { lat, lng, accuracy, heading, speed, deliveryId } = req.body;

    if (lat === undefined || lng === undefined) {
      throw new AppError('lat and lng are required', 400);
    }

    const record = await prisma.agentLocation.create({
      data: {
        userId: req.user!.id,
        deliveryId: deliveryId || null,
        lat: parseFloat(lat),
        lng: parseFloat(lng),
        accuracy: accuracy !== undefined ? parseFloat(accuracy) : null,
        heading: heading !== undefined ? parseFloat(heading) : null,
        speed: speed !== undefined ? parseFloat(speed) : null,
      },
    });

    res.status(201).json(record);
  } catch (err) {
    next(err);
  }
};

// GET /api/tracking/agents
// Returns the latest position of each active sales person (for the manager map)
export const getAgentPositions = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    // Get latest location per user within the last 8 hours (active shift)
    const cutoff = new Date(Date.now() - 8 * 60 * 60 * 1000);

    const latest = await prisma.agentLocation.findMany({
      where: {
        recordedAt: { gte: cutoff },
        user: { role: { in: ['SALES_PERSON', 'ORDER_BOOKER'] } },
      },
      orderBy: { recordedAt: 'desc' },
      include: {
        user: { select: { id: true, name: true, employeeCode: true, role: true, routeId: true } },
      },
    });

    // De-duplicate: keep only the most recent record per user
    const seen = new Set<string>();
    const positions = latest.filter(loc => {
      if (seen.has(loc.userId)) return false;
      seen.add(loc.userId);
      return true;
    });

    res.json(positions);
  } catch (err) {
    next(err);
  }
};

// GET /api/tracking/agents/:userId/trail
// Returns the full location trail for one agent today (for replaying their path)
export const getAgentTrail = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { userId } = req.params;

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const trail = await prisma.agentLocation.findMany({
      where: {
        userId,
        recordedAt: { gte: today, lt: tomorrow },
      },
      orderBy: { recordedAt: 'asc' },
    });

    res.json(trail);
  } catch (err) {
    next(err);
  }
};

// GET /api/tracking/routes/:routeId
// Returns all outlets on a route with their GPS coordinates and delivery status (for route map)
export const getRouteMap = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { routeId } = req.params;

    const route = await prisma.route.findUnique({
      where: { id: routeId },
      include: {
        territory: { select: { name: true } },
        outlets: {
          select: {
            id: true,
            outletCode: true,
            name: true,
            ownerName: true,
            phone: true,
            gpsLat: true,
            gpsLng: true,
            address: true,
            landmark: true,
            status: true,
            outletType: true,
            lastDeliveryDate: true,
            lastVisitDate: true,
            lastOrderDate: true,
            // Include delivery info for this outlet
            orders: {
              where: { delivery: { isNot: null } }, // Only orders with deliveries
              select: {
                id: true,
                orderNumber: true,
                status: true,
                totalValue: true,
                delivery: {
                  select: {
                    id: true,
                    status: true,
                    deliveredAt: true,
                    salesperson: { select: { id: true, name: true, employeeCode: true } },
                  },
                },
              },
              orderBy: { orderDate: 'desc' },
              take: 1, // Only latest delivery per outlet
            },
          },
          orderBy: { name: 'asc' },
        },
      },
    });

    if (!route) throw new AppError('Route not found', 404);

    res.json(route);
  } catch (err) {
    next(err);
  }
};
