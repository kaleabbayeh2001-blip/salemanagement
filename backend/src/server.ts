import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import dotenv from 'dotenv';

dotenv.config();

// ── Env validation ───────────────────────────────
// Fail fast at startup rather than crashing silently on the first request.
const REQUIRED_ENV = ['DATABASE_URL', 'JWT_SECRET', 'JWT_REFRESH_SECRET'] as const;
for (const key of REQUIRED_ENV) {
  if (!process.env[key]) {
    console.error(`❌ Missing required environment variable: ${key}`);
    process.exit(1);
  }
}

import { authRouter } from './modules/auth/auth.routes';
import { usersRouter } from './modules/users/users.routes';
import { brandsRouter } from './modules/brands/brands.routes';
import { productsRouter } from './modules/products/products.routes';
import { outletsRouter } from './modules/outlets/outlets.routes';
import { routesRouter } from './modules/routes/routes.routes';
import { ordersRouter } from './modules/orders/orders.routes';
import { deliveriesRouter } from './modules/deliveries/deliveries.routes';
import { inventoryRouter } from './modules/inventory/inventory.routes';
import { cashRouter } from './modules/cash/cash.routes';
import { reportsRouter } from './modules/reports/reports.routes';
import { auditRouter } from './modules/audit/audit.routes';
import { attendanceRouter } from './modules/attendance/attendance.routes';
import { trackingRouter } from './modules/tracking/tracking.routes';
import { kpiTargetsRouter } from './modules/kpi-targets/kpi-targets.routes';
import { landmarksRouter } from './modules/landmarks/landmarks.routes';
import { warehousesRouter } from './modules/warehouses/warehouses.routes';
import { errorHandler } from './middleware/errorHandler';
import { logger } from './utils/logger';
import { prisma } from './config/database';
import { bootstrapAdmin } from './utils/bootstrapAdmin';
import { startScheduledGINProcessor } from './utils/scheduledGins';

const app = express();
const PORT = process.env.PORT || 3001;
const HOST = process.env.HOST || '0.0.0.0';

// ── Security ────────────────────────────────────
app.set('trust proxy', 'loopback');
app.use(helmet());
app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (mobile apps, curl, Postman)
    if (!origin) return callback(null, true);
    const allowedStrings = (process.env.CORS_ORIGIN || 'http://localhost:5173')
      .split(',').map(s => s.trim());
    const allowed = [
      ...allowedStrings,
      // Allow all Vercel preview deployments
      /^https:\/\/.*\.vercel\.app$/,
      // Allow any device on the local network
      /^http:\/\/192\.168\.\d{1,3}\.\d{1,3}/,
      /^http:\/\/10\.\d{1,3}\.\d{1,3}\.\d{1,3}/,
      /^http:\/\/172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}/,
    ];
    const isAllowed = allowed.some(p =>
      typeof p === 'string' ? p === origin : p.test(origin)
    );
    callback(null, isAllowed);
  },
  credentials: true,
}));

// ── Rate limiting ────────────────────────────────
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 500,
  message: { error: 'Too many requests, please try again later.' },
});
app.use('/api/', limiter);

// ── Body parsing ─────────────────────────────────
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// ── Logging ──────────────────────────────────────
app.use(morgan('combined', {
  stream: { write: (msg) => logger.http(msg.trim()) },
}));

// ── Health check ─────────────────────────────────
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString(), service: 'STIKA DMS API' });
});

// ── Routes ───────────────────────────────────────
app.use('/api/auth',          authRouter);
app.use('/api/users',         usersRouter);
app.use('/api/brands',        brandsRouter);
app.use('/api/products',      productsRouter);
app.use('/api/outlets',       outletsRouter);
app.use('/api/routes',        routesRouter);
app.use('/api/orders',        ordersRouter);
app.use('/api/deliveries',    deliveriesRouter);
app.use('/api/inventory',     inventoryRouter);
app.use('/api/cash',          cashRouter);
app.use('/api/reports',       reportsRouter);
app.use('/api/audit',         auditRouter);
app.use('/api/attendance',    attendanceRouter);
app.use('/api/tracking',      trackingRouter);
app.use('/api/kpi-targets',   kpiTargetsRouter);
app.use('/api/landmarks',     landmarksRouter);
app.use('/api/warehouses',    warehousesRouter);

// ── 404 ───────────────────────────────────────────
app.use((_req, res) => {
  res.status(404).json({ error: 'Endpoint not found' });
});

// ── Error handler ─────────────────────────────────
app.use(errorHandler);

const server = app.listen(Number(PORT), HOST, async () => {
  logger.info(`STIKA DMS API running on ${HOST}:${PORT} [${process.env.NODE_ENV}]`);
  // Always ensure the hardcoded System Admin account exists.
  await bootstrapAdmin();
  // Start the background scheduler that processes future-dated GINs.
  startScheduledGINProcessor();
});

// ── Graceful shutdown ─────────────────────────────
// Render (and other container hosts) send SIGTERM before killing the process.
// Without this handler, Prisma leaves connections open, which can cause
// connection pool exhaustion on the next deploy's startup.
const shutdown = async (signal: string) => {
  logger.info(`${signal} received — shutting down gracefully`);
  server.close(async () => {
    await prisma.$disconnect();
    logger.info('Database disconnected. Process exiting.');
    process.exit(0);
  });
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT',  () => shutdown('SIGINT'));

export default app;
