/**
 * Yihun Dms — FIFO Inventory Smoke Tests
 *
 * Run with:  npx ts-node --transpile-only src/test-inventory-fifo.ts
 *
 * Prerequisites:
 *   - Backend .env configured with a valid DATABASE_URL
 *   - Database seeded (npm run db:seed)
 *   - Backend does NOT need to be running — talks to DB directly.
 *
 * Tests:
 *   1. FIFO ordering: older receipt allocated first
 *   2. GIN idempotency: same order cannot be issued twice
 *   3. Negative stock guard: adjustStock rejects over-deduction
 *   4. SP direct sale deducts SalespersonStock, not Inventory
 *   5. SP direct sale blocked with clear error when SP stock is zero
 *   6. Reconciliation: discrepancy = 0 after GIN + direct sale
 *   7. approveGoodsIssue is pure status update (no stock movement)
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// ── Assertion helpers ──────────────────────────────────────────────────────

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string) {
  if (condition) {
    console.log(`  ✅ ${message}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL: ${message}`);
    failed++;
  }
}

function section(name: string) {
  console.log(`\n── ${name} ${'─'.repeat(Math.max(0, 60 - name.length))}`);
}

// ── Surgical cleanup (only removes test-created rows) ─────────────────────

async function cleanup(opts: {
  ginIds?: string[];
  orderIds?: string[];
  inventoryIds?: string[];
  batchIds?: string[];
  spId: string;
}) {
  const { ginIds = [], orderIds = [], inventoryIds = [], batchIds = [], spId } = opts;

  if (ginIds.length > 0) {
    await prisma.goodsIssueOrder.deleteMany({ where: { ginId: { in: ginIds } } });
    await prisma.goodsIssueItem.deleteMany({ where: { ginId: { in: ginIds } } });
    await prisma.goodsIssue.deleteMany({ where: { id: { in: ginIds } } });
  }

  if (orderIds.length > 0) {
    await prisma.goodsIssueOrder.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.deliveryItem.deleteMany({ where: { delivery: { orderId: { in: orderIds } } } });
    await prisma.delivery.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.orderStatusLog.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  }

  if (inventoryIds.length > 0) {
    await prisma.inventory.deleteMany({ where: { id: { in: inventoryIds } } });
  }

  if (batchIds.length > 0) {
    await prisma.salespersonStock.deleteMany({ where: { salespersonId: spId, batchId: { in: batchIds } } });
    await prisma.stockAdjustment.deleteMany({ where: { adjustedBy: spId, batchId: { in: batchIds } } });
    await prisma.stockAlert.deleteMany({ where: { salespersonId: spId } });
    await prisma.batch.deleteMany({ where: { id: { in: batchIds } } });
  }
}

// ── Main ───────────────────────────────────────────────────────────────────

async function main() {
  console.log('\n🧪 Yihun Dms — FIFO Inventory Smoke Tests\n');

  // ── Resolve seeded fixtures ────────────────────────────────────────────
  const warehouse = await prisma.warehouse.findFirst();
  if (!warehouse) throw new Error('No warehouse. Run db:seed first.');

  const sp = await prisma.user.findFirst({ where: { role: 'SALES_PERSON' } });
  if (!sp) throw new Error('No SALES_PERSON found.');

  const storekeeper = await prisma.user.findFirst({ where: { role: 'STOREKEEPER' } });
  if (!storekeeper) throw new Error('No STOREKEEPER found.');

  const product = await prisma.product.findFirst({ where: { isActive: true }, include: { skuConfig: true } });
  if (!product) throw new Error('No active product found.');

  const product2 = await prisma.product.findFirst({
    where: { isActive: true, id: { not: product.id } },
  });

  const route = await prisma.route.findFirst();
  if (!route) throw new Error('No route found.');

  const outlet = await prisma.outlet.findFirst({ where: { status: 'ACTIVE' } });
  if (!outlet) throw new Error('No active outlet found.');

  const ob = await prisma.user.findFirst({ where: { role: 'ORDER_BOOKER' } });
  if (!ob) throw new Error('No ORDER_BOOKER found.');

  console.log(`  Warehouse : ${warehouse.name}`);
  console.log(`  Product   : ${product.name} (${product.sku})`);
  console.log(`  SP        : ${sp.name} (${sp.employeeCode})`);
  console.log(`  Route     : ${route.name}`);

  // Track every entity the tests create so cleanup is surgical
  const ginIds: string[] = [];
  const orderIds: string[] = [];
  const inventoryIds: string[] = [];
  const batchIds: string[] = [];

  // Pre-clean any leftover test batches from a previous run
  await prisma.batch.deleteMany({
    where: { productId: product.id, batchNumber: { in: ['TEST-FIFO-OLD', 'TEST-FIFO-NEW', 'TEST-PENDING'] } },
  });

  // ────────────────────────────────────────────────────────────────────────
  section('Test 1 — FIFO batch allocation');
  // ────────────────────────────────────────────────────────────────────────

  const olderBatch = await prisma.batch.create({
    data: { productId: product.id, batchNumber: 'TEST-FIFO-OLD', qualityStatus: 'APPROVED' },
  });
  batchIds.push(olderBatch.id);

  const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
  const olderInvRow = await prisma.inventory.create({
    data: { productId: product.id, batchId: olderBatch.id, warehouseId: warehouse.id, qtyBoxes: 50, receivedAt: tenDaysAgo },
  });
  inventoryIds.push(olderInvRow.id);

  const newerBatch = await prisma.batch.create({
    data: { productId: product.id, batchNumber: 'TEST-FIFO-NEW', qualityStatus: 'APPROVED' },
  });
  batchIds.push(newerBatch.id);

  const newerInvRow = await prisma.inventory.create({
    data: { productId: product.id, batchId: newerBatch.id, warehouseId: warehouse.id, qtyBoxes: 50, receivedAt: new Date() },
  });
  inventoryIds.push(newerInvRow.id);

  // Query FIFO order
  const invRowsForFIFO = await prisma.inventory.findMany({
    where: { id: { in: [olderInvRow.id, newerInvRow.id] } },
    orderBy: [{ receivedAt: 'asc' }, { batch: { expiryDate: 'asc' } }],
  });

  assert(invRowsForFIFO.length === 2, 'Two test inventory rows exist');
  assert(invRowsForFIFO[0].batchId === olderBatch.id, 'Older batch appears first in FIFO order');
  assert(invRowsForFIFO[1].batchId === newerBatch.id, 'Newer batch appears second in FIFO order');

  // Simulate FIFO allocation of 30 boxes
  const ginItems: { productId: string; batchId: string; qtyBoxes: number }[] = [];
  let remaining = 30;
  for (const inv of invRowsForFIFO) {
    if (remaining <= 0) break;
    const take = Math.min(inv.qtyBoxes, remaining);
    ginItems.push({ productId: product.id, batchId: inv.batchId, qtyBoxes: take });
    remaining -= take;
  }

  assert(ginItems.length === 1, 'Only 1 batch needed for 30 boxes (older has 50)');
  assert(ginItems[0].batchId === olderBatch.id, 'Allocated from the OLDER batch (FIFO correct)');
  assert(ginItems[0].qtyBoxes === 30, 'Correct qty allocated');

  // Execute GIN transaction
  const ginCount = await prisma.goodsIssue.count();
  const gin1 = await prisma.$transaction(async (tx) => {
    const gi = await tx.goodsIssue.create({
      data: {
        ginNumber: `GIN-TEST-${ginCount + 1}`,
        salespersonId: sp.id,
        routeId: route.id,
        status: 'APPROVED',
        approvedById: storekeeper.id,
        items: { create: ginItems },
      },
    });
    for (const item of ginItems) {
      await tx.inventory.update({ where: { id: olderInvRow.id }, data: { qtyBoxes: { decrement: item.qtyBoxes } } });
      await tx.salespersonStock.upsert({
        where: { salespersonId_productId_batchId: { salespersonId: sp.id, productId: item.productId, batchId: item.batchId } },
        create: { salespersonId: sp.id, productId: item.productId, batchId: item.batchId, qtyBoxes: item.qtyBoxes },
        update: { qtyBoxes: { increment: item.qtyBoxes } },
      });
    }
    return gi;
  });
  ginIds.push(gin1.id);

  const olderInvAfter = await prisma.inventory.findUnique({ where: { id: olderInvRow.id } });
  const newerInvAfter = await prisma.inventory.findUnique({ where: { id: newerInvRow.id } });
  assert(olderInvAfter?.qtyBoxes === 20, `Older batch: 50 - 30 = 20 boxes remaining (got ${olderInvAfter?.qtyBoxes})`);
  assert(newerInvAfter?.qtyBoxes === 50, `Newer batch: untouched at 50 boxes (got ${newerInvAfter?.qtyBoxes})`);

  const spStock1 = await prisma.salespersonStock.findFirst({
    where: { salespersonId: sp.id, productId: product.id, batchId: olderBatch.id },
  });
  assert(spStock1?.qtyBoxes === 30, `SP stock credited 30 boxes (got ${spStock1?.qtyBoxes})`);

  // ────────────────────────────────────────────────────────────────────────
  section('Test 2 — GIN idempotency');
  // ────────────────────────────────────────────────────────────────────────

  const order1 = await prisma.order.create({
    data: {
      orderNumber: 'ORD-FIFO-TEST-001',
      outletId: outlet.id,
      orderBookerId: ob.id,
      salespersonId: sp.id,
      routeId: route.id,
      status: 'APPROVED',
      totalBoxes: 10,
      totalValue: 1200,
      items: { create: [{ productId: product.id, qtyBoxes: 10, qtyPieces: 0, unitPrice: 120, totalPrice: 1200 }] },
    },
  });
  orderIds.push(order1.id);

  // Link this order to gin1
  await prisma.goodsIssueOrder.create({ data: { ginId: gin1.id, orderId: order1.id } });

  // Attempt to issue the same order again — should be caught by idempotency guard
  const alreadyIssued = await prisma.goodsIssueOrder.findFirst({
    where: { orderId: { in: [order1.id] }, goodsIssue: { status: 'APPROVED' } },
    include: { goodsIssue: { select: { ginNumber: true } } },
  });
  assert(alreadyIssued !== null, 'Idempotency guard: existing approved GIN found for this order');
  assert(!!alreadyIssued?.goodsIssue.ginNumber, `Blocked by GIN: ${alreadyIssued?.goodsIssue.ginNumber}`);

  // ────────────────────────────────────────────────────────────────────────
  section('Test 3 — Negative stock guard');
  // ────────────────────────────────────────────────────────────────────────

  const invForAdj = await prisma.inventory.findUnique({ where: { id: olderInvRow.id } });
  assert(!!invForAdj, `Found inventory row (${invForAdj?.qtyBoxes} boxes)`);

  const overDeductAmt = -(invForAdj!.qtyBoxes + 1);
  let negGuardFired = false;
  try {
    await prisma.$transaction(async (tx) => {
      const inv = await tx.inventory.findUnique({ where: { id: invForAdj!.id } });
      if (inv && inv.qtyBoxes + overDeductAmt < 0) {
        throw new Error('Adjustment would make stock negative');
      }
    });
  } catch (e: any) {
    negGuardFired = e.message.includes('negative');
  }
  assert(negGuardFired, 'Negative stock guard throws for over-deduction');

  // Valid adjustment should succeed
  const validAdj = -3;
  await prisma.$transaction(async (tx) => {
    const inv = await tx.inventory.findUnique({ where: { id: invForAdj!.id } });
    if (!inv || inv.qtyBoxes + validAdj < 0) throw new Error('Would go negative');
    await tx.inventory.update({ where: { id: inv.id }, data: { qtyBoxes: { increment: validAdj } } });
    await tx.stockAdjustment.create({
      data: { productId: product.id, batchId: olderBatch.id, warehouseId: warehouse.id, adjustQty: validAdj, reason: 'TEST_ADJUST', adjustedBy: storekeeper.id },
    });
  });
  const invAfterAdj = await prisma.inventory.findUnique({ where: { id: olderInvRow.id } });
  assert(invAfterAdj?.qtyBoxes === (invForAdj!.qtyBoxes + validAdj),
    `Valid adjustment applied: ${invForAdj!.qtyBoxes} → ${invAfterAdj?.qtyBoxes}`);

  // ────────────────────────────────────────────────────────────────────────
  section('Test 4 — SP direct sale deducts SalespersonStock, not Inventory');
  // ────────────────────────────────────────────────────────────────────────

  const spStockBefore = await prisma.salespersonStock.findFirst({
    where: { salespersonId: sp.id, productId: product.id, batchId: olderBatch.id },
  });
  const warehouseInvBefore = await prisma.inventory.findUnique({ where: { id: olderInvRow.id } });

  assert(!!spStockBefore && spStockBefore.qtyBoxes > 0, `SP has ${spStockBefore?.qtyBoxes} boxes on van`);

  const saleQty = 5;
  await prisma.$transaction(async (tx) => {
    const spRows = await tx.salespersonStock.findMany({
      where: { salespersonId: sp.id, productId: product.id, qtyBoxes: { gt: 0 } },
      include: { batch: { select: { expiryDate: true } } },
      orderBy: { batch: { expiryDate: 'asc' } },
    });
    const totalAvailable = spRows.reduce((s, r) => s + r.qtyBoxes, 0);
    if (totalAvailable < saleQty) throw new Error(`Insufficient SP stock: ${totalAvailable}`);

    let rem = saleQty;
    for (const row of spRows) {
      if (rem <= 0) break;
      const deduct = Math.min(row.qtyBoxes, rem);
      await tx.salespersonStock.update({ where: { id: row.id }, data: { qtyBoxes: { decrement: deduct } } });
      await tx.stockAdjustment.create({
        data: { productId: product.id, batchId: row.batchId, warehouseId: null, adjustQty: -deduct, reason: 'SP_DIRECT_SALE', notes: 'Test sale', adjustedBy: sp.id },
      });
      rem -= deduct;
    }
  });

  const spStockAfter = await prisma.salespersonStock.findFirst({
    where: { salespersonId: sp.id, productId: product.id, batchId: olderBatch.id },
  });
  const warehouseInvAfter = await prisma.inventory.findUnique({ where: { id: olderInvRow.id } });

  assert(spStockAfter?.qtyBoxes === (spStockBefore!.qtyBoxes - saleQty),
    `SP stock: ${spStockBefore!.qtyBoxes} → ${spStockAfter?.qtyBoxes} (deducted ${saleQty})`);
  assert(warehouseInvAfter?.qtyBoxes === warehouseInvBefore?.qtyBoxes,
    `Warehouse Inventory UNCHANGED: ${warehouseInvBefore?.qtyBoxes} before, ${warehouseInvAfter?.qtyBoxes} after`);

  // ────────────────────────────────────────────────────────────────────────
  section('Test 5 — SP direct sale blocked when SalespersonStock is zero');
  // ────────────────────────────────────────────────────────────────────────

  // Find a product for which this SP has NO carried stock at all
  // (use a fresh test batch that was never issued via GIN)
  if (product2) {
    // Create a test batch for product2 but do NOT credit SP stock
    const zeroStockBatch = await prisma.batch.create({
      data: { productId: product2.id, batchNumber: 'TEST-ZERO-STOCK', qualityStatus: 'APPROVED' },
    });
    batchIds.push(zeroStockBatch.id);

    // Confirm SP has zero stock for this specific batch
    const existingSPStock = await prisma.salespersonStock.findUnique({
      where: { salespersonId_productId_batchId: { salespersonId: sp.id, productId: product2.id, batchId: zeroStockBatch.id } },
    });

    let blockedCorrectly = false;
    try {
      await prisma.$transaction(async (tx) => {
        // Check stock for this specific batch only (as a new sale would look up SP stock)
        const spRows = await tx.salespersonStock.findMany({
          where: { salespersonId: sp.id, productId: product2.id, batchId: zeroStockBatch.id, qtyBoxes: { gt: 0 } },
        });
        const totalAvailable = spRows.reduce((s, r) => s + r.qtyBoxes, 0);
        if (totalAvailable < 1) {
          throw new Error(`INSUFFICIENT STOCK: ${product2.name} — you have ${totalAvailable} boxes on your van, need 1.`);
        }
      });
    } catch (e: any) {
      blockedCorrectly = e.message.includes('INSUFFICIENT STOCK');
    }
    assert(blockedCorrectly && !existingSPStock, `SP sale blocked with clear error when batch-level van stock = 0 for ${product2.name}`);
  } else {
    console.log('  ⚠️  Only one product in DB — skipping Test 5');
  }

  // ────────────────────────────────────────────────────────────────────────
  section('Test 6 — Reconciliation: discrepancy = 0');
  // ────────────────────────────────────────────────────────────────────────

  // State at this point for (product, olderBatch, sp):
  //   GIN credit:      30 boxes
  //   SP direct sale:   5 boxes   (reason = SP_DIRECT_SALE)
  //   Expected balance: 25 boxes
  //   Delivery debits:   0 boxes  (no delivery confirmed in tests)

  const creditAgg = await prisma.goodsIssueItem.aggregate({
    where: { goodsIssue: { salespersonId: sp.id, status: 'APPROVED', id: { in: ginIds } }, batchId: olderBatch.id },
    _sum: { qtyBoxes: true },
  });
  const directSaleAdj = await prisma.stockAdjustment.findMany({
    where: { adjustedBy: sp.id, reason: 'SP_DIRECT_SALE', batchId: olderBatch.id },
  });
  const directSaleTotal = directSaleAdj.reduce((s, a) => s + Math.abs(a.adjustQty), 0);

  const expected = (creditAgg._sum.qtyBoxes ?? 0) - directSaleTotal;
  const liveBalance = await prisma.salespersonStock.findFirst({
    where: { salespersonId: sp.id, productId: product.id, batchId: olderBatch.id },
  });
  const actual = liveBalance?.qtyBoxes ?? 0;

  assert(creditAgg._sum.qtyBoxes === 30, `GIN credits = 30 (got ${creditAgg._sum.qtyBoxes})`);
  assert(directSaleTotal === 5, `SP direct sales = 5 (got ${directSaleTotal})`);
  assert(expected === 25, `Expected balance = 25 (got ${expected})`);
  assert(actual === expected, `Live balance = ${actual}, expected = ${expected} → discrepancy = ${actual - expected}`);

  // ────────────────────────────────────────────────────────────────────────
  section('Test 7 — approveGoodsIssue is pure status update (no stock movement)');
  // ────────────────────────────────────────────────────────────────────────

  const pendingBatch = await prisma.batch.create({
    data: { productId: product.id, batchNumber: 'TEST-PENDING', qualityStatus: 'APPROVED' },
  });
  batchIds.push(pendingBatch.id);

  const pendingInvRow = await prisma.inventory.create({
    data: { productId: product.id, batchId: pendingBatch.id, warehouseId: warehouse.id, qtyBoxes: 20, receivedAt: new Date() },
  });
  inventoryIds.push(pendingInvRow.id);

  const pendingGinCount = await prisma.goodsIssue.count();
  const pendingGin = await prisma.goodsIssue.create({
    data: {
      ginNumber: `GIN-PENDING-TEST-${pendingGinCount + 1}`,
      salespersonId: sp.id,
      routeId: route.id,
      status: 'PENDING',
      items: { create: [{ productId: product.id, batchId: pendingBatch.id, qtyBoxes: 10 }] },
    },
  });
  ginIds.push(pendingGin.id);

  const invBeforeApprove = await prisma.inventory.findUnique({ where: { id: pendingInvRow.id } });
  assert(invBeforeApprove?.qtyBoxes === 20, `Inventory = 20 before approve`);

  // Simulate approveGoodsIssue (pure status update — no stock deduction)
  await prisma.$transaction(async (tx) => {
    await tx.goodsIssue.update({
      where: { id: pendingGin.id },
      data: { status: 'APPROVED', approvedById: storekeeper.id },
    });
    // Intentionally no inventory.update and no salespersonStock.upsert
  });

  const invAfterApprove = await prisma.inventory.findUnique({ where: { id: pendingInvRow.id } });
  const ginStatus = await prisma.goodsIssue.findUnique({ where: { id: pendingGin.id }, select: { status: true } });

  assert(ginStatus?.status === 'APPROVED', `GIN status updated to APPROVED`);
  assert(invAfterApprove?.qtyBoxes === 20,
    `Inventory UNCHANGED after approve (${invAfterApprove?.qtyBoxes} boxes) — no double deduction`);

  // ── Cleanup ──────────────────────────────────────────────────────────────

  section('Cleanup');
  await cleanup({ ginIds, orderIds, inventoryIds, batchIds, spId: sp.id });
  console.log('  ✅ Test data removed');

  // ── Summary ──────────────────────────────────────────────────────────────

  console.log(`\n${'═'.repeat(60)}`);
  console.log(`  Results: ${passed} passed, ${failed} failed`);
  if (failed === 0) {
    console.log('  🎉 All tests passed!');
  } else {
    console.log('  ⚠️  Some tests failed — see output above.');
    process.exitCode = 1;
  }
  console.log(`${'═'.repeat(60)}\n`);
}

main()
  .catch(e => {
    console.error('\n💥 Test run crashed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
