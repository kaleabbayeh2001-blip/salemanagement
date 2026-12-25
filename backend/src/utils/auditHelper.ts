import { prisma } from '../config/database';

export const createAuditLog = async (params: {
  entityType: string;
  entityId: string;
  action: string;
  oldValues?: object | null;
  newValues?: object | null;
  userId: string;
  ipAddress?: string;
}) => {
  await prisma.auditLog.create({
    data: {
      entityType: params.entityType,
      entityId: params.entityId,
      action: params.action,
      oldValues: params.oldValues ?? undefined,
      newValues: params.newValues ?? undefined,
      userId: params.userId,
      ipAddress: params.ipAddress,
    },
  });
};

export const generateNumber = (prefix: string, count: number): string => {
  const date = new Date();
  const yy = date.getFullYear().toString().slice(-2);
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const seq = String(count + 1).padStart(5, '0');
  return `${prefix}-${yy}${mm}-${seq}`;
};

// ─────────────────────────────────────────────────────────────────────────────
// LOCAL DAY RANGE (EAT UTC+3)
//
// Ethiopia is UTC+3 (no DST). Using UTC midnight causes cash records and KPI
// visits to bucket to the wrong day for confirmations made between 00:00–03:00
// local time (which is still the previous UTC day).
//
// Returns { dayStart, dayEnd } as UTC Date objects that represent the full
// local calendar day in EAT+3.
//
// Example: local "today" = 2026-10-20 (EAT+3)
//   dayStart = 2026-10-19T21:00:00.000Z  (midnight EAT)
//   dayEnd   = 2026-10-20T20:59:59.999Z  (23:59:59 EAT)
// ─────────────────────────────────────────────────────────────────────────────
const EAT_OFFSET_MS = 3 * 60 * 60 * 1000; // UTC+3 in milliseconds

export const getLocalDayRange = (now: Date = new Date()): { dayStart: Date; dayEnd: Date } => {
  // Shift the current UTC time forward by EAT offset to get "local" time,
  // then extract the local calendar date string (YYYY-MM-DD).
  const localMs   = now.getTime() + EAT_OFFSET_MS;
  const localDate = new Date(localMs);
  const localStr  = localDate.toISOString().slice(0, 10); // e.g. "2026-10-20"

  // Build UTC boundaries that correspond to midnight→23:59:59 in EAT+3
  const dayStart = new Date(`${localStr}T00:00:00.000Z`);
  dayStart.setTime(dayStart.getTime() - EAT_OFFSET_MS); // shift back to UTC

  const dayEnd = new Date(`${localStr}T23:59:59.999Z`);
  dayEnd.setTime(dayEnd.getTime() - EAT_OFFSET_MS); // shift back to UTC

  return { dayStart, dayEnd };
};
