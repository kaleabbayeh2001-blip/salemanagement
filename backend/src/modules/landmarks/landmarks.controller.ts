import { Response, NextFunction } from 'express';
import { prisma } from '../../config/database';
import { AppError } from '../../middleware/errorHandler';
import { AuthRequest } from '../../middleware/auth.middleware';

// GET /landmarks — returns active landmarks ordered by name
// Optional query param: ?search=<term>  (case-insensitive substring match on name or code)
export const getLandmarks = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const search = (req.query.search as string | undefined)?.trim();

    const where: any = { isActive: true };
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { code: { contains: search, mode: 'insensitive' } },
      ];
    }

    const landmarks = await prisma.landmark.findMany({
      where,
      orderBy: { name: 'asc' },
      select: { id: true, name: true, code: true, nextSeq: true },
    });
    res.json(landmarks);
  } catch (err) { next(err); }
};

// POST /landmarks — create a new landmark
// Body: { name: string }
// code is AUTO-GENERATED from the name (2-letter prefix, made unique with a numeric suffix if needed)
export const createLandmark = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { name } = req.body;

    if (!name) {
      throw new AppError('name is required', 400);
    }

    const normalizedName = name.trim();

    // Check for duplicate name first
    const existingName = await prisma.landmark.findFirst({
      where: { name: { equals: normalizedName, mode: 'insensitive' } },
    });
    if (existingName) {
      throw new AppError(`Landmark "${normalizedName}" already exists`, 409);
    }

    // Auto-generate a unique code from the name.
    // For Latin names: use letter initials (e.g. "Sarbet" → "SA").
    // For Amharic/non-Latin names: derive a 4-char hex prefix from the name's codepoints.
    // e.g. "ቃለ ሰፈር" → first char codepoint 0x1283 → base prefix "12"
    const latinLetters = normalizedName.replace(/[^a-zA-Z]/g, '').toUpperCase();
    // Build a stable alphabetic prefix from non-Latin names using codepoints
    const ethioPrefix = !latinLetters
      ? [...normalizedName.replace(/\s/g, '')].slice(0, 2)
          .map(c => c.codePointAt(0)!.toString(16).toUpperCase().slice(-2))
          .join('')
          .slice(0, 4) || 'LM'
      : '';
    const letters = latinLetters || ethioPrefix;
    let code = '';

    // Try progressively longer prefixes (2 chars, 3 chars, 4 chars)
    for (const len of [2, 3, 4]) {
      const candidate = letters.slice(0, len);
      if (!candidate) break;
      const taken = await prisma.landmark.findFirst({ where: { code: candidate } });
      if (!taken) { code = candidate; break; }
    }

    // If all prefix lengths are taken, append a numeric suffix to the base
    if (!code) {
      const base = letters.slice(0, 2) || 'LM';
      for (let i = 1; i <= 99; i++) {
        const candidate = `${base}${i}`.slice(0, 6);
        const taken = await prisma.landmark.findFirst({ where: { code: candidate } });
        if (!taken) { code = candidate; break; }
      }
    }

    if (!code) {
      throw new AppError('Could not generate a unique code for this landmark. Please contact support.', 500);
    }

    let landmark;
    try {
      landmark = await prisma.landmark.create({
        data: { name: normalizedName, code },
      });
    } catch (innerErr: any) {
      // Fallback: catch P2002 race condition
      if (innerErr?.code === 'P2002') {
        throw new AppError(`Landmark "${normalizedName}" already exists`, 409);
      }
      throw innerErr;
    }

    res.status(201).json(landmark);
  } catch (err) { next(err); }
};
