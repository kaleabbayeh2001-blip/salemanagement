import { Response, NextFunction } from 'express';
import { prisma } from '../../config/database';
import { AppError } from '../../middleware/errorHandler';
import { AuthRequest } from '../../middleware/auth.middleware';

export const getProducts = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { brandId, isActive, search } = req.query;
    const where: any = {};
    if (brandId) where.brandId = brandId;
    if (isActive !== undefined) where.isActive = isActive === 'true';
    if (search) {
      where.OR = [
        { name: { contains: search as string, mode: 'insensitive' } },
        { sku: { contains: search as string, mode: 'insensitive' } },
        { flavor: { contains: search as string, mode: 'insensitive' } },
      ];
    }

    const products = await prisma.product.findMany({
      where,
      include: {
        brand: { select: { name: true } },
        skuConfig: {
          include: { priceTiers: true },
        },
        _count: { select: { inventory: true } },
      },
      orderBy: [{ brand: { name: 'asc' } }, { name: 'asc' }],
    });

    res.json(products);
  } catch (err) { next(err); }
};

export const getProductById = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const product = await prisma.product.findUnique({
      where: { id: req.params.id },
      include: {
        brand: true,
        skuConfig: {
          include: { priceTiers: true },
        },
        inventory: {
          include: { batch: true, warehouse: true },
        },
        batches: { orderBy: { expiryDate: 'asc' } },
      },
    });
    if (!product) throw new AppError('Product not found', 404);
    res.json(product);
  } catch (err) { next(err); }
};

export const createProduct = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const {
      brandId, sku, name, flavor, weightGrams,
      piecesPerBox, boxesPerCarton, purchasePrice, uom,
      retailPrice, wholesalePrice,
    } = req.body;

    if (!brandId || !sku || !name) {
      throw new AppError('brandId, sku, and name are required', 400);
    }
    if (!retailPrice || !wholesalePrice) {
      throw new AppError('retailPrice and wholesalePrice are required', 400);
    }

    const product = await prisma.product.create({
      data: {
        brandId, sku, name, flavor, weightGrams,
        skuConfig: {
          create: {
            piecesPerBox:   piecesPerBox   || 100,
            boxesPerCarton: boxesPerCarton || 12,
            purchasePrice:  purchasePrice  || 0,
            uom:            uom            || 'Box',
            priceTiers: {
              create: [
                { tier: 'RETAIL',    price: parseFloat(retailPrice) },
                { tier: 'WHOLESALE', price: parseFloat(wholesalePrice) },
              ],
            },
          },
        },
      },
      include: {
        brand: true,
        skuConfig: { include: { priceTiers: true } },
      },
    });

    res.status(201).json(product);
  } catch (err) { next(err); }
};

export const updateProduct = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { name, flavor, weightGrams, isActive } = req.body;
    const product = await prisma.product.update({
      where: { id: req.params.id },
      data: { name, flavor, weightGrams, isActive },
      include: {
        brand: true,
        skuConfig: { include: { priceTiers: true } },
      },
    });
    res.json(product);
  } catch (err) { next(err); }
};

export const updateSkuConfig = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { piecesPerBox, boxesPerCarton, purchasePrice, uom } = req.body;
    const config = await prisma.skuConfig.update({
      where: { productId: req.params.id },
      data: { piecesPerBox, boxesPerCarton, purchasePrice, uom },
      include: { priceTiers: true },
    });
    res.json(config);
  } catch (err) { next(err); }
};

/**
 * PUT /api/products/:id/prices
 * Body: { retailPrice: number, wholesalePrice: number }
 * Upserts both price tiers for the product.
 */
export const updatePriceTiers = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { retailPrice, wholesalePrice } = req.body;
    if (retailPrice === undefined || wholesalePrice === undefined) {
      throw new AppError('retailPrice and wholesalePrice are required', 400);
    }

    const productId = req.params.id;

    // Ensure SkuConfig exists for this product
    const skuConfig = await prisma.skuConfig.findUnique({ where: { productId } });
    if (!skuConfig) throw new AppError('Product SKU config not found', 404);

    const [retail, wholesale] = await prisma.$transaction([
      prisma.productPriceTier.upsert({
        where: { productId_tier: { productId, tier: 'RETAIL' } },
        create: { productId, tier: 'RETAIL',    price: parseFloat(retailPrice) },
        update: { price: parseFloat(retailPrice) },
      }),
      prisma.productPriceTier.upsert({
        where: { productId_tier: { productId, tier: 'WHOLESALE' } },
        create: { productId, tier: 'WHOLESALE', price: parseFloat(wholesalePrice) },
        update: { price: parseFloat(wholesalePrice) },
      }),
    ]);

    res.json({ retail, wholesale });
  } catch (err) { next(err); }
};

/**
 * GET /api/products/:id/prices
 * Returns both price tiers for a product.
 */
export const getPriceTiers = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const tiers = await prisma.productPriceTier.findMany({
      where: { productId: req.params.id },
    });
    res.json(tiers);
  } catch (err) { next(err); }
};
