/**
 * Scheduled GIN Processor
 *
 * Runs every minute. Finds SCHEDULED GINs whose scheduledFor date is now or
 * in the past and executes the deferred half of the issue:
 *   1. Credits stock to the salesperson (SalespersonStock)
 *   2. Advances linked orders to READY_FOR_DELIVERY
 *   3. Flips GIN status to APPROVED
 *
 * Warehouse stock was already deducted at GIN creation time, so there is
 * nothing to touch in Inventory here.
 *
 * Safe to call concurrently: each GIN is updated inside a transaction and
 * checked for SCHEDULED status before processing, so a double-fire is harmless.
 */

import { prisma } from '../config/database';
import { createAuditLog } from './auditHelper';
import { logger } from './logger';

export async function processDueScheduledGins(): Promise<void> {
  const now = new Date();

  // Find all SCHEDULED GINs whose effective date has arrived
  const dueGins = await prisma.goodsIssue.findMany({
    where: {
      status: 'SCHEDULED',
      scheduledFor: { lte: now },
    },
    include: {
      items: true,
      orders: { select: { orderId: true } },
    },
  });

  if (dueGins.length === 0) return;

  logger.info(`[ScheduledGIN] Processing ${dueGins.length} due GIN(s)`);

  for (const gin of dueGins) {
    try {
      await prisma.$transaction(async (tx) => {
        // Re-check inside the transaction to guard against double-processing
        const current = await tx.goodsIssue.findUnique({
          where: { id: gin.id },
          select: { status: true },
        });
        if (!current || current.status !== 'SCHEDULED') return;

        // 1. Credit SP stock for each item
        for (const item of gin.items) {
          await tx.salespersonStock.upsert({
            where: {
              salespersonId_productId_batchId: {
                salespersonId: gin.salespersonId,
                productId: item.productId,
                batchId: item.batchId,
              },
            },
            create: {
              salespersonId: gin.salespersonId,
              productId: item.productId,
              batchId: item.batchId,
              qtyBoxes: item.qtyBoxes,
            },
            update: {
              qtyBoxes: { increment: item.qtyBoxes },
            },
          });
        }

        // 2. Advance linked orders to READY_FOR_DELIVERY
        const linkedOrderIds = gin.orders.map((o) => o.orderId);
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
                // No user actor for a scheduled job — use a system note instead
                userId: gin.salespersonId, // closest available actor; audit note clarifies
                notes: `Scheduled GIN ${gin.ginNumber} processed automatically`,
              },
            });
          }
        }

        // 3. Mark GIN as APPROVED
        await tx.goodsIssue.update({
          where: { id: gin.id },
          data: {
            status: 'APPROVED',
            // approvedById stays null for scheduled GINs (no human actor)
          },
        });
      });

      await createAuditLog({
        entityType: 'GoodsIssue',
        entityId: gin.id,
        action: 'SCHEDULED_PROCESSED',
        newValues: { ginNumber: gin.ginNumber, status: 'APPROVED', processedAt: now.toISOString() },
        userId: gin.salespersonId, // system action; best available actor
      });

      logger.info(`[ScheduledGIN] GIN ${gin.ginNumber} processed successfully`);
    } catch (err) {
      // Log the error but don't crash — other GINs should still process
      logger.error(`[ScheduledGIN] Failed to process GIN ${gin.ginNumber}: ${err}`);
    }
  }
}

/**
 * Start the background scheduler. Call once at server startup.
 * Runs processDueScheduledGins every 60 seconds.
 */
export function startScheduledGINProcessor(): void {
  logger.info('[ScheduledGIN] Scheduler started — checking every 60 seconds');

  // Run immediately on startup to catch any GINs that were due while the
  // server was down (e.g. overnight restart on the VPS).
  processDueScheduledGins().catch((err) =>
    logger.error(`[ScheduledGIN] Startup check failed: ${err}`)
  );

  setInterval(() => {
    processDueScheduledGins().catch((err) =>
      logger.error(`[ScheduledGIN] Interval check failed: ${err}`)
    );
  }, 60 * 1000);
}
