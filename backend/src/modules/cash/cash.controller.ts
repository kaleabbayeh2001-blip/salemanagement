import { Response, NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { AppError } from '../../middleware/errorHandler';
import { AuthRequest } from '../../middleware/auth.middleware';

// Consistent UTC-safe date range — matches how reports.controller builds ranges
const getDateRange = (dateStr: string) => {
  const start = new Date(`${dateStr}T00:00:00.000Z`);
  const end   = new Date(`${dateStr}T23:59:59.999Z`);
  return { start, end };
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * bankDeposits array item sent by the client:
 *   { bankName: 'CBE' | 'TeleBirr' | <free text>, amount: number, depositRef: string, depositDate?: string }
 */
interface BankDepositInput {
  bankName: string;
  amount: number | string;
  depositRef: string;
  depositDate?: string;
}

/** Validate and normalise an array of bank deposit inputs. Throws AppError on bad data. */
function parseBankDeposits(raw: any[]): { bankName: string; amount: number; depositRef: string; depositDate?: Date }[] {
  return raw.map((item, i) => {
    if (!item.bankName || !String(item.bankName).trim()) {
      throw new AppError(`bankDeposits[${i}].bankName is required`, 400);
    }
    const amount = parseFloat(item.amount);
    if (isNaN(amount) || amount <= 0) {
      throw new AppError(`bankDeposits[${i}].amount must be a positive number`, 400);
    }
    if (!item.depositRef || !String(item.depositRef).trim()) {
      throw new AppError(`bankDeposits[${i}].depositRef (bank slip / transfer reference) is required`, 400);
    }
    return {
      bankName:    String(item.bankName).trim(),
      amount,
      depositRef:  String(item.depositRef).trim(),
      depositDate: item.depositDate ? new Date(item.depositDate) : undefined,
    };
  });
}

// ─── Handlers ────────────────────────────────────────────────────────────────

export const getCashRecords = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { salespersonId, date, startDate, endDate, status, page = '1', limit = '20' } = req.query;
    const where: any = {};

    if (req.user!.role === 'SALES_PERSON') where.salespersonId = req.user!.id;
    if (salespersonId) where.salespersonId = salespersonId;

    // Date filtering: a single day, or an explicit start/end range.
    if (date) {
      const { start, end } = getDateRange(date as string);
      where.recordDate = { gte: start, lte: end };
    } else if (startDate || endDate) {
      where.recordDate = {
        ...(startDate && { gte: new Date(`${startDate}T00:00:00.000Z`) }),
        ...(endDate   && { lte: new Date(`${endDate}T23:59:59.999Z`) }),
      };
    }

    // Status filters surface cash that still needs action across ALL dates —
    // e.g. a salesperson who forgot to deposit a previous day's collection.
    //   pending      = collected but not fully deposited & not reconciled
    //                  (salesperson still needs to submit the deposit)
    //   unreconciled = a deposit was submitted but not yet confirmed by finance
    //                  (accountant still needs to reconcile it)
    if (status === 'pending') {
      where.reconciledAt = null;
      where.variance = { gte: 0.01 };
    } else if (status === 'unreconciled') {
      where.reconciledAt = null;
      where.cashDeposited = { gte: 0.01 };
    }

    // For backlog/status views, oldest-first surfaces the longest-pending cash;
    // for ordinary date views keep newest-first.
    const order = status
      ? { recordDate: 'asc' as const }
      : { recordDate: 'desc' as const };

    const [records, total] = await Promise.all([
      prisma.cashRecord.findMany({
        where,
        skip: (parseInt(page as string) - 1) * parseInt(limit as string),
        take: parseInt(limit as string),
        include: {
          salesperson:  { select: { name: true, employeeCode: true } },
          bankDeposits: { orderBy: { createdAt: 'asc' } },
        },
        orderBy: order,
      }),
      prisma.cashRecord.count({ where }),
    ]);

    res.json({ data: records, total });
  } catch (err) { next(err); }
};

export const getCashSummary = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { startDate, endDate, status } = req.query;
    const where: any = {};

    if (startDate && endDate) {
      where.recordDate = {
        gte: new Date(`${startDate}T00:00:00.000Z`),
        lte: new Date(`${endDate}T23:59:59.999Z`),
      };
    }

    // Optional status filters (see getCashRecords for semantics).
    if (status === 'pending') {
      where.reconciledAt = null;
      where.variance = { gte: 0.01 };
    } else if (status === 'unreconciled') {
      where.reconciledAt = null;
      where.cashDeposited = { gte: 0.01 };
    }

    const summary = await prisma.cashRecord.aggregate({
      where,
      _sum: {
        cashCollected: true,
        cashDeposited: true,
        bankDeposited: true,
        cashHandedOver: true,
        variance: true,
      },
      _count: true,
    });

    res.json(summary);
  } catch (err) { next(err); }
};

export const createCashRecord = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const {
      cashCollected,
      // ── New multi-bank array ──────────────────────────────────────
      bankDeposits,          // BankDepositInput[]  (preferred)
      // ── Legacy single-bank / cash-handover fields ────────────────
      bankDeposited,         // legacy: single bank amount
      cashHandedOver,        // amount handed to finance person (unchanged)
      cashDeposited: legacyCashDeposited,
      depositMethod,
      depositRef,
      receivedBy,
      depositDate,
      notes,
    } = req.body;

    if (cashCollected === undefined) throw new AppError('cashCollected is required', 400);

    const resolvedCashHandedOver = parseFloat(cashHandedOver ?? 0);

    // ── Resolve bank total ────────────────────────────────────────────────────
    let parsedBankDeposits: ReturnType<typeof parseBankDeposits> = [];
    let finalBank = 0;

    if (Array.isArray(bankDeposits) && bankDeposits.length > 0) {
      // New multi-bank path
      parsedBankDeposits = parseBankDeposits(bankDeposits);
      finalBank = parsedBankDeposits.reduce((s, d) => s + d.amount, 0);
    } else {
      // Legacy single-bank path
      const resolvedBankDeposited = parseFloat(bankDeposited ?? 0);
      const legacy = parseFloat(legacyCashDeposited ?? 0);
      finalBank = resolvedBankDeposited;
      if (legacy > 0 && finalBank === 0 && resolvedCashHandedOver === 0) {
        if (depositMethod === 'BANK') finalBank = legacy;
      }
      // Build a synthetic single BankDeposit row if a bank amount was provided
      if (finalBank > 0) {
        if (!depositRef) throw new AppError('depositRef (bank slip/transfer reference) is required for bank deposits', 400);
        parsedBankDeposits = [{
          bankName:   'Bank',
          amount:     finalBank,
          depositRef: String(depositRef).trim(),
          depositDate: depositDate ? new Date(depositDate) : undefined,
        }];
      }
    }

    const finalCash    = resolvedCashHandedOver;
    const totalDeposited = finalBank + finalCash;

    // Determine effective deposit method
    let effectiveMethod: 'BANK' | 'CASH' | 'SPLIT' | null = null;
    if (finalBank > 0 && finalCash > 0)  effectiveMethod = 'SPLIT';
    else if (finalBank > 0)              effectiveMethod = 'BANK';
    else if (finalCash > 0)              effectiveMethod = 'CASH';

    // Validate cash hand-over reference
    if (finalCash > 0 && !receivedBy) {
      throw new AppError('receivedBy (finance person name) is required for cash hand-over deposits', 400);
    }

    const variance = (parseFloat(cashCollected) || 0) - totalDeposited;

    // Single transaction: create the CashRecord + all BankDeposit rows
    const record = await prisma.$transaction(async (tx) => {
      const cr = await tx.cashRecord.create({
        data: {
          salespersonId:  req.user!.id,
          cashCollected:  parseFloat(cashCollected),
          bankDeposited:  finalBank,
          cashHandedOver: finalCash,
          cashDeposited:  totalDeposited,
          depositMethod:  effectiveMethod as any,
          depositRef:     parsedBankDeposits.length === 1 ? parsedBankDeposits[0].depositRef : null,
          receivedBy:     finalCash > 0 ? receivedBy : null,
          depositDate:    depositDate ? new Date(depositDate) : undefined,
          variance,
          notes,
        },
      });

      if (parsedBankDeposits.length > 0) {
        await tx.bankDeposit.createMany({
          data: parsedBankDeposits.map((d) => ({
            cashRecordId: cr.id,
            bankName:     d.bankName,
            amount:       d.amount,
            depositRef:   d.depositRef,
            depositDate:  d.depositDate,
          })),
        });
      }

      return tx.cashRecord.findUnique({
        where: { id: cr.id },
        include: { bankDeposits: { orderBy: { createdAt: 'asc' } } },
      });
    });

    res.status(201).json(record);
  } catch (err) { next(err); }
};

export const updateCashRecord = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const {
      cashCollected,
      // ── New multi-bank array ──────────────────────────────────────
      bankDeposits,          // BankDepositInput[] (preferred)
      // ── Legacy single-bank / cash-handover fields ────────────────
      bankDeposited,
      cashHandedOver,
      cashDeposited: legacyCashDeposited,
      depositMethod,
      depositRef,
      receivedBy,
      depositDate,
      notes,
    } = req.body;

    const existing = await prisma.cashRecord.findUnique({
      where: { id: req.params.id },
      include: { bankDeposits: true },
    });
    if (!existing) throw new AppError('Cash record not found', 404);

    // Only the owner or admin can update; cannot update a reconciled record
    if (existing.salespersonId !== req.user!.id && req.user!.role !== 'SYSTEM_ADMIN') {
      throw new AppError('You can only update your own cash records', 403);
    }
    if (existing.reconciledAt) {
      throw new AppError('Cannot update a reconciled cash record', 400);
    }

    const newCollected = cashCollected !== undefined
      ? parseFloat(cashCollected)
      : existing.cashCollected;

    // ── Resolve bank total ────────────────────────────────────────────────────
    let parsedBankDeposits: ReturnType<typeof parseBankDeposits> = [];
    let finalBank = 0;

    if (Array.isArray(bankDeposits) && bankDeposits.length > 0) {
      parsedBankDeposits = parseBankDeposits(bankDeposits);
      finalBank = parsedBankDeposits.reduce((s, d) => s + d.amount, 0);
    } else {
      // Legacy path
      let legacyBank = bankDeposited !== undefined ? parseFloat(bankDeposited) : (existing.bankDeposited ?? 0);
      const legacy   = legacyCashDeposited !== undefined ? parseFloat(legacyCashDeposited) : null;
      if (legacy !== null && bankDeposited === undefined) {
        const method = depositMethod ?? existing.depositMethod;
        if (method === 'BANK') legacyBank = legacy;
      }
      finalBank = legacyBank;

      // If existing BankDeposit rows exist, keep them (don't wipe on a pure cash-handover update)
      if (finalBank > 0) {
        const ref = depositRef ?? existing.depositRef;
        if (!ref || !String(ref).trim()) throw new AppError('depositRef is required for bank deposits', 400);
        parsedBankDeposits = [{
          bankName:    existing.bankDeposits.length > 0 ? existing.bankDeposits[0].bankName : 'Bank',
          amount:      finalBank,
          depositRef:  String(ref).trim(),
          depositDate: depositDate ? new Date(depositDate) : existing.bankDeposits[0]?.depositDate ?? undefined,
        }];
      }
    }

    const finalCash = cashHandedOver !== undefined
      ? parseFloat(cashHandedOver)
      : (existing.cashHandedOver ?? 0);

    const totalDeposited = finalBank + finalCash;

    // Determine effective deposit method
    let effectiveMethod: 'BANK' | 'CASH' | 'SPLIT' | null = null;
    if (finalBank > 0 && finalCash > 0)  effectiveMethod = 'SPLIT';
    else if (finalBank > 0)              effectiveMethod = 'BANK';
    else if (finalCash > 0)              effectiveMethod = 'CASH';

    if (finalCash > 0) {
      const rb = receivedBy ?? existing.receivedBy;
      if (!rb || !String(rb).trim()) throw new AppError('receivedBy (finance person name) is required for cash hand-over deposits', 400);
    }

    const variance = newCollected - totalDeposited;

    const record = await prisma.$transaction(async (tx) => {
      await tx.cashRecord.update({
        where: { id: req.params.id },
        data: {
          cashCollected:  newCollected,
          bankDeposited:  finalBank,
          cashHandedOver: finalCash,
          cashDeposited:  totalDeposited,
          depositMethod:  effectiveMethod as any,
          depositRef:     parsedBankDeposits.length === 1 ? parsedBankDeposits[0].depositRef : (finalBank > 0 ? existing.depositRef : null),
          receivedBy:     finalCash > 0 ? (receivedBy ?? existing.receivedBy) : null,
          depositDate:    depositDate ? new Date(depositDate) : existing.depositDate,
          variance,
          notes:          notes ?? existing.notes,
        },
      });

      // Replace all existing BankDeposit rows with the new set
      if (parsedBankDeposits.length > 0) {
        await tx.bankDeposit.deleteMany({ where: { cashRecordId: req.params.id } });
        await tx.bankDeposit.createMany({
          data: parsedBankDeposits.map((d) => ({
            cashRecordId: req.params.id,
            bankName:     d.bankName,
            amount:       d.amount,
            depositRef:   d.depositRef,
            depositDate:  d.depositDate,
          })),
        });
      }

      return tx.cashRecord.findUnique({
        where: { id: req.params.id },
        include: { bankDeposits: { orderBy: { createdAt: 'asc' } } },
      });
    });

    res.json(record);
  } catch (err) { next(err); }
};

export const getCashReceipt = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const record = await prisma.cashRecord.findUnique({
      where: { id: req.params.id },
      include: {
        salesperson: { select: { id: true, name: true, employeeCode: true } },
        bankDeposits: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!record) throw new AppError('Cash record not found', 404);

    // Date range: start/end of recordDate in UTC
    const start = new Date(record.recordDate);
    start.setUTCHours(0, 0, 0, 0);
    const end = new Date(record.recordDate);
    end.setUTCHours(23, 59, 59, 999);

    // Fetch delivered deliveries for that salesperson on that date
    const deliveries = await prisma.delivery.findMany({
      where: {
        salespersonId: record.salespersonId,
        scheduledDate: { gte: start, lte: end },
        status: { in: ['DELIVERED', 'PARTIALLY_DELIVERED'] },
      },
      include: {
        items: {
          include: {
            orderItem: {
              select: {
                unitPrice: true,
                product: { select: { id: true, name: true, sku: true } },
              },
            },
          },
        },
      },
    });

    // Aggregate delivery items by product — use the locked orderItem.unitPrice
    const productMap = new Map<string, {
      productId: string; productName: string; sku: string;
      qtyBoxes: number; unitPrice: number; lineTotal: number;
    }>();

    for (const delivery of deliveries) {
      for (const item of delivery.items) {
        const orderItem = item.orderItem;
        if (!orderItem?.product) continue;
        const pid      = orderItem.product.id;
        const unitPrice = orderItem.unitPrice;
        const boxes    = item.deliveredBoxes ?? 0;
        if (productMap.has(pid)) {
          const existing = productMap.get(pid)!;
          existing.qtyBoxes += boxes;
          existing.lineTotal += unitPrice * boxes;
        } else {
          productMap.set(pid, {
            productId:   pid,
            productName: orderItem.product.name,
            sku:         orderItem.product.sku,
            qtyBoxes:    boxes,
            unitPrice,
            lineTotal:   unitPrice * boxes,
          });
        }
      }
    }

    const deliveryItems = Array.from(productMap.values());

    // Fetch reconciled-by user name
    let reconciledByName: string | null = null;
    if (record.reconciledBy) {
      const user = await prisma.user.findUnique({
        where: { id: record.reconciledBy },
        select: { name: true },
      });
      reconciledByName = user?.name ?? null;
    }

    res.json({ cashRecord: record, deliveryItems, reconciledByName });
  } catch (err) { next(err); }
};

export const deleteCashRecord = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const existing = await prisma.cashRecord.findUnique({
      where: { id: req.params.id },
      include: { bankDeposits: true },
    });
    if (!existing) throw new AppError('Cash record not found', 404);

    // Only the owner salesperson or admin can delete
    if (existing.salespersonId !== req.user!.id && req.user!.role !== 'SYSTEM_ADMIN') {
      throw new AppError('You can only delete your own cash records', 403);
    }

    // Cannot delete a reconciled record — real money was confirmed
    if (existing.reconciledAt) {
      throw new AppError('Cannot delete a reconciled cash record', 400);
    }

    // Cannot delete auto-created records (tied to real deliveries)
    if (existing.notes === 'Auto-created from delivery confirmations') {
      throw new AppError('Cannot delete an auto-created cash record. Only manually entered records can be deleted.', 400);
    }

    await prisma.$transaction(async (tx) => {
      // BankDeposit rows are cascade-deleted, but we delete explicitly for the audit snapshot
      await tx.bankDeposit.deleteMany({ where: { cashRecordId: existing.id } });
      await tx.cashRecord.delete({ where: { id: existing.id } });

      // Write permanent audit trail
      await tx.auditLog.create({
        data: {
          entityType: 'CashRecord',
          entityId:   existing.id,
          action:     'DELETE',
          oldValues:  {
            id:             existing.id,
            salespersonId:  existing.salespersonId,
            recordDate:     existing.recordDate,
            cashCollected:  existing.cashCollected,
            cashDeposited:  existing.cashDeposited,
            bankDeposited:  existing.bankDeposited,
            cashHandedOver: existing.cashHandedOver,
            depositMethod:  existing.depositMethod,
            depositRef:     existing.depositRef,
            receivedBy:     existing.receivedBy,
            depositDate:    existing.depositDate,
            variance:       existing.variance,
            notes:          existing.notes,
            bankDeposits:   existing.bankDeposits.map((bd) => ({
              id:          bd.id,
              bankName:    bd.bankName,
              amount:      bd.amount,
              depositRef:  bd.depositRef,
              depositDate: bd.depositDate,
            })),
          },
          newValues: Prisma.JsonNull,
          userId:    req.user!.id,
        },
      });
    });

    res.json({ message: 'Cash record deleted successfully' });
  } catch (err) { next(err); }
};

export const reconcileCash = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { notes } = req.body;

    const existing = await prisma.cashRecord.findUnique({
      where: { id: req.params.id },
      include: { bankDeposits: true },
    });
    if (!existing) throw new AppError('Cash record not found', 404);
    if (existing.reconciledAt) throw new AppError('Record is already reconciled', 400);

    // Append accountant notes below any existing rep notes
    let mergedNotes = existing.notes ?? undefined;
    if (notes && notes.trim()) {
      const accountantNote = `[Accountant] ${notes.trim()}`;
      mergedNotes = existing.notes
        ? `${existing.notes}\n${accountantNote}`
        : accountantNote;
    }

    const record = await prisma.cashRecord.update({
      where: { id: req.params.id },
      data: {
        reconciledBy: req.user!.id,
        reconciledAt: new Date(),
        ...(mergedNotes !== undefined && { notes: mergedNotes }),
      },
      include: { bankDeposits: { orderBy: { createdAt: 'asc' } } },
    });
    res.json(record);
  } catch (err) { next(err); }
};
