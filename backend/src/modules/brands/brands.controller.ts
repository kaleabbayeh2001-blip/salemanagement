import { Response, NextFunction } from 'express';
import { prisma } from '../../config/database';
import { AppError } from '../../middleware/errorHandler';
import { AuthRequest } from '../../middleware/auth.middleware';

export const getBrands = async (_req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const brands = await prisma.brand.findMany({
      include: { _count: { select: { products: true } } },
      orderBy: { name: 'asc' },
    });
    res.json(brands);
  } catch (err) { next(err); }
};

export const createBrand = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { name, manufacturer } = req.body;
    if (!name || !manufacturer) throw new AppError('name and manufacturer are required', 400);
    const brand = await prisma.brand.create({ data: { name, manufacturer } });
    res.status(201).json(brand);
  } catch (err) { next(err); }
};

export const updateBrand = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const brand = await prisma.brand.update({
      where: { id: req.params.id },
      data: req.body,
    });
    res.json(brand);
  } catch (err) { next(err); }
};
