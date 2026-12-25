import { OutletType, PriceTier, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { AppError } from '../middleware/errorHandler';

/**
 * Maps an outlet type to the correct price tier.
 * WHOLESALE outlets  → WHOLESALE tier
 * RETAIL / MINIMARKET / SUPERMARKET → RETAIL tier
 */
export function outletTypeToPriceTier(outletType: OutletType): PriceTier {
  return outletType === 'WHOLESALE' ? 'WHOLESALE' : 'RETAIL';
}

/**
 * Resolves the unit price (per box) for a product given the outlet type.
 * Throws a clear 400 error if the tier has not been configured — no silent fallback.
 * Pass a Prisma transaction client as `tx` when calling inside a $transaction block.
 */
export async function resolveUnitPrice(
  productId: string,
  outletType: OutletType,
  tx?: Prisma.TransactionClient,
): Promise<number> {
  const db = tx ?? prisma;
  const tier = outletTypeToPriceTier(outletType);

  const priceTier = await db.productPriceTier.findUnique({
    where: { productId_tier: { productId, tier } },
    select: { price: true },
  });

  if (!priceTier) {
    throw new AppError(
      `No ${tier.toLowerCase()} price set for product ${productId}. ` +
      `Please configure prices in Admin → Products before placing an order.`,
      400,
    );
  }

  return priceTier.price;
}

/**
 * Resolves the unit price (per box) for a product for an EXPLICIT price tier,
 * regardless of outlet type. Used by the delivery pricing-correction tool so a
 * manager can re-price an order to WHOLESALE (or RETAIL) directly.
 * Throws a clear 400 error if the tier has not been configured — no silent fallback.
 * Pass a Prisma transaction client as `tx` when calling inside a $transaction block.
 */
export async function resolvePriceByTier(
  productId: string,
  tier: PriceTier,
  tx?: Prisma.TransactionClient,
): Promise<number> {
  const db = tx ?? prisma;
  const priceTier = await db.productPriceTier.findUnique({
    where: { productId_tier: { productId, tier } },
    select: { price: true },
  });

  if (!priceTier) {
    throw new AppError(
      `No ${tier.toLowerCase()} price set for product ${productId}. ` +
      `Please configure prices in Admin → Products before applying this change.`,
      400,
    );
  }

  return priceTier.price;
}
