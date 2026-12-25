/**
 * STIKA DMS — Demo Data Seed
 * Addis Ababa locations, December 1–25 2026
 * Run: npx ts-node prisma/demo-seed.ts
 */

import { PrismaClient, UserRole, OrderStatus, DeliveryStatus, OutletType, OutletStatus } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

// ── Helpers ──────────────────────────────────────────────────────────────────

function dateAt(day: number, hour = 9, minute = 0) {
  return new Date(2026, 11, day, hour, minute, 0); // December is month 11
}

function rand(min: number, max: number) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

let orderSeq = 1;
let ginSeq = 1;
let grSeq = 1;
let returnSeq = 1;

function nextOrderNum() { return `ORD-${String(orderSeq++).padStart(5, '0')}`; }
function nextGinNum()   { return `GIN-${String(ginSeq++).padStart(4, '0')}`; }
function nextGrNum()    { return `GRN-${String(grSeq++).padStart(4, '0')}`; }
function nextReturnNum(){ return `RTN-${String(returnSeq++).padStart(4, '0')}`; }

// ── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  console.log('🌱 Starting demo data seed...\n');

  const pw = await bcrypt.hash('Password123!', 12);

  // ── 1. Territories & Routes ───────────────────────────────────────────────
  console.log('📍 Creating territories and routes...');

  const territories = await Promise.all([
    prisma.territory.upsert({ where: { name: 'Kirkos' },    update: {}, create: { name: 'Kirkos',    region: 'Addis Ababa' } }),
    prisma.territory.upsert({ where: { name: 'Bole' },      update: {}, create: { name: 'Bole',      region: 'Addis Ababa' } }),
    prisma.territory.upsert({ where: { name: 'Yeka' },      update: {}, create: { name: 'Yeka',      region: 'Addis Ababa' } }),
    prisma.territory.upsert({ where: { name: 'Akaki' },     update: {}, create: { name: 'Akaki',     region: 'Addis Ababa' } }),
  ]);

  const [tKirkos, tBole, tYeka, tAkaki] = territories;

  const routes = await Promise.all([
    prisma.route.upsert({ where: { routeCode: 'RT-001' }, update: {}, create: { routeCode: 'RT-001', name: 'Kirkos Central',   territoryId: tKirkos.id } }),
    prisma.route.upsert({ where: { routeCode: 'RT-002' }, update: {}, create: { routeCode: 'RT-002', name: 'Bole Road',        territoryId: tBole.id   } }),
    prisma.route.upsert({ where: { routeCode: 'RT-003' }, update: {}, create: { routeCode: 'RT-003', name: 'Yeka Heights',     territoryId: tYeka.id   } }),
    prisma.route.upsert({ where: { routeCode: 'RT-004' }, update: {}, create: { routeCode: 'RT-004', name: 'Akaki Kality',     territoryId: tAkaki.id  } }),
  ]);

  const [rKirkos, rBole, rYeka, rAkaki] = routes;

  // ── 2. Warehouse ──────────────────────────────────────────────────────────
  console.log('🏭 Creating warehouse...');
  const warehouse = await prisma.warehouse.upsert({
    where: { code: 'WH-001' },
    update: {},
    create: { code: 'WH-001', name: 'Main Warehouse — Akaki', location: 'Akaki Kality, Addis Ababa' },
  });

  // ── 3. Users ──────────────────────────────────────────────────────────────
  console.log('👥 Creating users...');

  const gmUser = await prisma.user.upsert({
    where: { email: 'gm@stika.com' },
    update: {},
    create: { employeeCode: 'EMP-001', name: 'Abebe Girma',    email: 'gm@stika.com',    passwordHash: pw, role: UserRole.GENERAL_MANAGER },
  });

  const sp1 = await prisma.user.upsert({
    where: { email: 'sp1@stika.com' },
    update: { routeId: rKirkos.id },
    create: { employeeCode: 'EMP-002', name: 'Kebede Tadesse', email: 'sp1@stika.com',   passwordHash: pw, role: UserRole.SALES_PERSON,    routeId: rKirkos.id },
  });

  const sp2 = await prisma.user.upsert({
    where: { email: 'sp2@stika.com' },
    update: { routeId: rBole.id },
    create: { employeeCode: 'EMP-006', name: 'Yonas Tesfaye',  email: 'sp2@stika.com',   passwordHash: pw, role: UserRole.SALES_PERSON,    routeId: rBole.id   },
  });

  const ob1 = await prisma.user.upsert({
    where: { email: 'ob1@stika.com' },
    update: { routeId: rKirkos.id },
    create: { employeeCode: 'EMP-003', name: 'Tigist Bekele',  email: 'ob1@stika.com',   passwordHash: pw, role: UserRole.ORDER_BOOKER,    routeId: rKirkos.id },
  });

  const ob2 = await prisma.user.upsert({
    where: { email: 'ob2@stika.com' },
    update: { routeId: rBole.id },
    create: { employeeCode: 'EMP-007', name: 'Hana Mulugeta',  email: 'ob2@stika.com',   passwordHash: pw, role: UserRole.ORDER_BOOKER,    routeId: rBole.id   },
  });

  const accUser = await prisma.user.upsert({
    where: { email: 'acc@stika.com' },
    update: {},
    create: { employeeCode: 'EMP-004', name: 'Meron Hailu',    email: 'acc@stika.com',   passwordHash: pw, role: UserRole.ACCOUNTANT },
  });

  const storeUser = await prisma.user.upsert({
    where: { email: 'store@stika.com' },
    update: {},
    create: { employeeCode: 'EMP-005', name: 'Dawit Alemu',    email: 'store@stika.com', passwordHash: pw, role: UserRole.STOREKEEPER },
  });

  // Assign storekeeper to warehouse
  await prisma.userWarehouse.upsert({
    where: { userId_warehouseId: { userId: storeUser.id, warehouseId: warehouse.id } },
    update: {},
    create: { userId: storeUser.id, warehouseId: warehouse.id, isPrimary: true },
  });

  // ── 4. Brands & Products ──────────────────────────────────────────────────
  console.log('🍬 Creating brands and products...');

  const apexBrand = await prisma.brand.upsert({
    where: { name: 'Apex Confectionery' },
    update: {},
    create: { name: 'Apex Confectionery', manufacturer: 'Apex Confectionery PLC' },
  });

  const tikaBrand = await prisma.brand.upsert({
    where: { name: 'Tika Foods' },
    update: {},
    create: { name: 'Tika Foods', manufacturer: 'Tika Foods PLC' },
  });

  type ProductDef = { brandId: string; sku: string; name: string; flavor: string; purchasePrice: number; wholesalePrice: number; retailPrice: number };

  const productDefs: ProductDef[] = [
    { brandId: apexBrand.id, sku: 'APX-CHOC-001', name: 'Apex Chocolate',      flavor: 'Milk Chocolate',  purchasePrice: 180, wholesalePrice: 220, retailPrice: 250 },
    { brandId: apexBrand.id, sku: 'APX-CHOC-002', name: 'Apex Chocolate',      flavor: 'Dark Chocolate',  purchasePrice: 190, wholesalePrice: 230, retailPrice: 260 },
    { brandId: apexBrand.id, sku: 'APX-CAND-001', name: 'Apex Candy',          flavor: 'Strawberry',      purchasePrice: 120, wholesalePrice: 150, retailPrice: 180 },
    { brandId: apexBrand.id, sku: 'APX-CAND-002', name: 'Apex Candy',          flavor: 'Mango',           purchasePrice: 120, wholesalePrice: 150, retailPrice: 180 },
    { brandId: apexBrand.id, sku: 'APX-WAF-001',  name: 'Apex Wafer',          flavor: 'Vanilla',         purchasePrice: 140, wholesalePrice: 170, retailPrice: 200 },
    { brandId: tikaBrand.id, sku: 'TKA-BIS-001',  name: 'Tika Biscuit',        flavor: 'Plain',           purchasePrice: 100, wholesalePrice: 130, retailPrice: 160 },
    { brandId: tikaBrand.id, sku: 'TKA-BIS-002',  name: 'Tika Biscuit',        flavor: 'Chocolate',       purchasePrice: 110, wholesalePrice: 140, retailPrice: 170 },
    { brandId: tikaBrand.id, sku: 'TKA-GUM-001',  name: 'Tika Chewing Gum',   flavor: 'Spearmint',       purchasePrice:  80, wholesalePrice: 100, retailPrice: 130 },
  ];

  const products = [];
  for (const pd of productDefs) {
    const product = await prisma.product.upsert({
      where: { sku: pd.sku },
      update: {},
      create: { brandId: pd.brandId, sku: pd.sku, name: pd.name, flavor: pd.flavor },
    });

    const existing = await prisma.skuConfig.findUnique({ where: { productId: product.id } });
    if (!existing) {
      const config = await prisma.skuConfig.create({
        data: { productId: product.id, piecesPerBox: 100, boxesPerCarton: 12, purchasePrice: pd.purchasePrice, uom: 'Box', minimumBoxes: 10 },
      });
      await prisma.productPriceTier.createMany({
        data: [
          { productId: product.id, tier: 'WHOLESALE', price: pd.wholesalePrice },
          { productId: product.id, tier: 'RETAIL',    price: pd.retailPrice    },
        ],
        skipDuplicates: true,
      });
    }

    products.push(product);
  }

  // ── 5. Batches & Inventory ────────────────────────────────────────────────
  console.log('📦 Creating inventory...');

  const batches: Array<{ product: { id: string; sku: string; name: string }, batch: { id: string } }> = [];
  for (const product of products) {
    const batch = await prisma.batch.upsert({
      where: { productId_batchNumber: { productId: product.id, batchNumber: `BATCH-${product.sku}-DEC26` } },
      update: {},
      create: {
        productId: product.id,
        batchNumber: `BATCH-${product.sku}-DEC26`,
        mfgDate:    new Date(2026, 10, 1),
        expiryDate: new Date(2027, 10, 1),
      },
    });
    batches.push({ product, batch });

    // GRN
    const grNumber = nextGrNum();
    const existingGr = await prisma.goodsReceipt.findUnique({ where: { grNumber } });
    if (!existingGr) {
      const gr = await prisma.goodsReceipt.create({
        data: {
          grNumber,
          supplierName: 'Apex Confectionery PLC',
          receivedById: storeUser.id,
          date: dateAt(1, 8),
          status: 'APPROVED',
          notes: 'Opening stock for December',
          items: { create: { productId: product.id, batchId: batch.id, qtyBoxes: 500 } },
        },
      });
    }

    // Inventory
    await prisma.inventory.upsert({
      where: { productId_batchId_warehouseId: { productId: product.id, batchId: batch.id, warehouseId: warehouse.id } },
      update: { qtyBoxes: { increment: 0 } },
      create: { productId: product.id, batchId: batch.id, warehouseId: warehouse.id, qtyBoxes: 500, qtyPieces: 50000, receivedAt: dateAt(1, 8) },
    });
  }

  // ── 6. Outlets ────────────────────────────────────────────────────────────
  console.log('🏪 Creating outlets...');

  type OutletDef = { outletCode: string; name: string; ownerName: string; phone: string; address: string; landmark: string; gpsLat: number; gpsLng: number; routeId: string; outletType: OutletType };

  const outletDefs: OutletDef[] = [
    // Kirkos Route
    { outletCode: 'KA-001', name: 'Meseret Mini Market',    ownerName: 'Meseret Alemu',   phone: '0911001001', address: 'Kirkos, near St. Gabriel Church',   landmark: 'Kirkos',    gpsLat: 9.0208, gpsLng: 38.7574, routeId: rKirkos.id, outletType: OutletType.MINIMARKET },
    { outletCode: 'KA-002', name: 'Biruk Wholesale',        ownerName: 'Biruk Haile',     phone: '0911001002', address: 'Kirkos, Merkato area',               landmark: 'Merkato',   gpsLat: 9.0352, gpsLng: 38.7469, routeId: rKirkos.id, outletType: OutletType.WHOLESALE  },
    { outletCode: 'KA-003', name: 'Eden Supermarket',       ownerName: 'Eden Tesfaye',    phone: '0911001003', address: 'Arat Kilo, Addis Ababa',             landmark: 'Arat Kilo', gpsLat: 9.0337, gpsLng: 38.7640, routeId: rKirkos.id, outletType: OutletType.SUPERMARKET},
    { outletCode: 'KA-004', name: 'Selam Retail Shop',      ownerName: 'Selam Girma',     phone: '0911001004', address: 'Piazza, Addis Ababa',                landmark: 'Piazza',    gpsLat: 9.0368, gpsLng: 38.7527, routeId: rKirkos.id, outletType: OutletType.RETAIL     },
    { outletCode: 'KA-005', name: 'Teshome General Store',  ownerName: 'Teshome Bekele',  phone: '0911001005', address: 'Teklehaimanot, Addis Ababa',         landmark: 'Tekle',     gpsLat: 9.0310, gpsLng: 38.7510, routeId: rKirkos.id, outletType: OutletType.RETAIL     },
    { outletCode: 'KA-006', name: 'Almaz Mini Market',      ownerName: 'Almaz Desta',     phone: '0911001006', address: 'Lideta, Addis Ababa',                landmark: 'Lideta',    gpsLat: 9.0180, gpsLng: 38.7430, routeId: rKirkos.id, outletType: OutletType.MINIMARKET },
    { outletCode: 'KA-007', name: 'Habtamu Wholesale',      ownerName: 'Habtamu Kebede',  phone: '0911001007', address: 'Merkato, Addis Ababa',               landmark: 'Merkato',   gpsLat: 9.0370, gpsLng: 38.7450, routeId: rKirkos.id, outletType: OutletType.WHOLESALE  },
    // Bole Route
    { outletCode: 'BO-001', name: 'Bole Mini Mart',         ownerName: 'Rahel Mekonen',   phone: '0911002001', address: 'Bole Road, near Airport',            landmark: 'Bole',      gpsLat: 8.9969, gpsLng: 38.7987, routeId: rBole.id,   outletType: OutletType.MINIMARKET },
    { outletCode: 'BO-002', name: 'CMC Superstore',         ownerName: 'Girma Tadesse',   phone: '0911002002', address: 'CMC, Addis Ababa',                   landmark: 'CMC',       gpsLat: 9.0127, gpsLng: 38.8201, routeId: rBole.id,   outletType: OutletType.SUPERMARKET},
    { outletCode: 'BO-003', name: 'Friendship Retail',      ownerName: 'Hiwot Assefa',    phone: '0911002003', address: 'Friendship area, Addis Ababa',       landmark: 'Friendship',gpsLat: 8.9910, gpsLng: 38.7890, routeId: rBole.id,   outletType: OutletType.RETAIL     },
    { outletCode: 'BO-004', name: 'Atlas Wholesale',        ownerName: 'Solomon Worku',   phone: '0911002004', address: 'Atlas area, Addis Ababa',            landmark: 'Atlas',     gpsLat: 9.0050, gpsLng: 38.8100, routeId: rBole.id,   outletType: OutletType.WHOLESALE  },
    { outletCode: 'BO-005', name: 'Sarbet Mini Market',     ownerName: 'Bethlehem Yosef', phone: '0911002005', address: 'Sarbet, Addis Ababa',                landmark: 'Sarbet',    gpsLat: 8.9850, gpsLng: 38.7730, routeId: rBole.id,   outletType: OutletType.MINIMARKET },
    { outletCode: 'BO-006', name: 'Megenagna General Shop', ownerName: 'Tesfaye Worku',   phone: '0911002006', address: 'Megenagna, Addis Ababa',             landmark: 'Megenagna', gpsLat: 9.0200, gpsLng: 38.8250, routeId: rBole.id,   outletType: OutletType.RETAIL     },
    // Yeka Route
    { outletCode: 'YK-001', name: 'Yeka Heights Shop',      ownerName: 'Mulunesh Hailu',  phone: '0911003001', address: 'Yeka, Addis Ababa',                  landmark: 'Yeka',      gpsLat: 9.0450, gpsLng: 38.8300, routeId: rYeka.id,   outletType: OutletType.RETAIL     },
    { outletCode: 'YK-002', name: 'Kotebe Mini Market',     ownerName: 'Daniel Fekadu',   phone: '0911003002', address: 'Kotebe, Addis Ababa',                landmark: 'Kotebe',    gpsLat: 9.0530, gpsLng: 38.8420, routeId: rYeka.id,   outletType: OutletType.MINIMARKET },
    { outletCode: 'YK-003', name: 'Jemo Wholesale',         ownerName: 'Zerihun Alemu',   phone: '0911003003', address: 'Jemo, Addis Ababa',                  landmark: 'Jemo',      gpsLat: 8.9700, gpsLng: 38.7200, routeId: rYeka.id,   outletType: OutletType.WHOLESALE  },
    // Akaki Route
    { outletCode: 'AK-001', name: 'Kality Retail',          ownerName: 'Kebede Mamo',     phone: '0911004001', address: 'Akaki Kality, Addis Ababa',          landmark: 'Kality',    gpsLat: 8.9270, gpsLng: 38.7980, routeId: rAkaki.id,  outletType: OutletType.RETAIL     },
    { outletCode: 'AK-002', name: 'Lebu Mini Market',       ownerName: 'Tigist Mamo',     phone: '0911004002', address: 'Lebu, Addis Ababa',                  landmark: 'Lebu',      gpsLat: 8.9150, gpsLng: 38.7850, routeId: rAkaki.id,  outletType: OutletType.MINIMARKET },
  ];

  const outlets: Array<{ id: string; routeId: string; outletType: string }> = [];
  for (const od of outletDefs) {
    const outlet = await prisma.outlet.upsert({
      where: { outletCode: od.outletCode },
      update: {},
      create: { ...od, status: OutletStatus.ACTIVE, sequence: outlets.length + 1 },
    });
    outlets.push(outlet);
  }

  const kirkosOutlets = outlets.filter(o => o.routeId === rKirkos.id);
  const boleOutlets   = outlets.filter(o => o.routeId === rBole.id);

  // ── 7. Landmarks ─────────────────────────────────────────────────────────
  console.log('🗺️  Creating landmarks...');
  const landmarkDefs = [
    { name: 'Kirkos',    code: 'KA' },
    { name: 'Bole',      code: 'BO' },
    { name: 'Yeka',      code: 'YK' },
    { name: 'Akaki',     code: 'AK' },
    { name: 'Merkato',   code: 'MK' },
    { name: 'Piazza',    code: 'PZ' },
    { name: 'Megenagna', code: 'MG' },
  ];
  for (const ld of landmarkDefs) {
    await prisma.landmark.upsert({ where: { code: ld.code }, update: {}, create: { name: ld.name, code: ld.code, nextSeq: 10 } });
  }

  // ── 8. GINs (Stock issued to salespersons) ────────────────────────────────
  console.log('📤 Creating goods issue notes...');

  // Issue stock to SP1 on Dec 1
  const gin1Number = nextGinNum();
  const existingGin1 = await prisma.goodsIssue.findUnique({ where: { ginNumber: gin1Number } });
  if (!existingGin1) {
    await prisma.goodsIssue.create({
      data: {
        ginNumber: gin1Number,
        salespersonId: sp1.id,
        routeId: rKirkos.id,
        approvedById: gmUser.id,
        warehouseId: warehouse.id,
        date: dateAt(1, 7, 30),
        status: 'APPROVED',
        items: {
          create: batches.slice(0, 5).map(({ product, batch }) => ({
            productId: product.id, batchId: batch.id, qtyBoxes: 50,
          })),
        },
      },
    });
  }

  // Issue stock to SP2 on Dec 1
  const gin2Number = nextGinNum();
  const existingGin2 = await prisma.goodsIssue.findUnique({ where: { ginNumber: gin2Number } });
  if (!existingGin2) {
    await prisma.goodsIssue.create({
      data: {
        ginNumber: gin2Number,
        salespersonId: sp2.id,
        routeId: rBole.id,
        approvedById: gmUser.id,
        warehouseId: warehouse.id,
        date: dateAt(1, 7, 30),
        status: 'APPROVED',
        items: {
          create: batches.slice(0, 5).map(({ product, batch }) => ({
            productId: product.id, batchId: batch.id, qtyBoxes: 50,
          })),
        },
      },
    });
  }

  // Mid-month restocking GINs
  const gin3Number = nextGinNum();
  const existingGin3 = await prisma.goodsIssue.findUnique({ where: { ginNumber: gin3Number } });
  if (!existingGin3) {
    await prisma.goodsIssue.create({
      data: {
        ginNumber: gin3Number,
        salespersonId: sp1.id,
        routeId: rKirkos.id,
        approvedById: gmUser.id,
        warehouseId: warehouse.id,
        date: dateAt(15, 7, 30),
        status: 'APPROVED',
        items: {
          create: batches.slice(0, 5).map(({ product, batch }) => ({
            productId: product.id, batchId: batch.id, qtyBoxes: 40,
          })),
        },
      },
    });
  }

  // ── 9. Orders & Deliveries (Dec 1–25) ────────────────────────────────────
  console.log('📋 Creating orders and deliveries...');

  const workDays = [
    1,2,3,4,5, 8,9,10,11,12, 15,16,17,18,19, 22,23,24,25
  ];

  for (const day of workDays) {
    // SP1 / OB1 — Kirkos route (4-5 outlets per day)
    const kirkosDaily = kirkosOutlets.slice(0, rand(4, 6));
    for (const outlet of kirkosDaily) {
      const orderNum = nextOrderNum();
      const existing = await prisma.order.findUnique({ where: { orderNumber: orderNum } });
      if (existing) continue;

      const isDelivered = day <= 23;
      const isFailed    = isDelivered && Math.random() < 0.08;
      const orderDate   = dateAt(day, rand(8, 11));
      const delivDate   = dateAt(day + 1, rand(7, 9));

      const orderStatus: OrderStatus = isFailed
        ? OrderStatus.FAILED
        : isDelivered
          ? OrderStatus.DELIVERED
          : OrderStatus.APPROVED;

      // Pick 2-3 products per order
      const orderProducts = batches.slice(0, rand(2, 4));
      const isWholesale = outlet.outletType === OutletType.WHOLESALE;
      const unitPrice = isWholesale ? 220 : 250;

      const order = await prisma.order.create({
        data: {
          orderNumber:   orderNum,
          outletId:      outlet.id,
          orderBookerId: ob1.id,
          salespersonId: sp1.id,
          routeId:       rKirkos.id,
          orderDate,
          deliveryDate:  delivDate,
          status:        orderStatus,
          totalBoxes:    orderProducts.length * 10,
          totalValue:    orderProducts.length * 10 * unitPrice,
          items: {
            create: orderProducts.map(({ product }) => ({
              productId:  product.id,
              qtyBoxes:   10,
              qtyPieces:  0,
              unitPrice,
              totalPrice: 10 * unitPrice,
            })),
          },
        },
        include: { items: true },
      });

      // Create delivery
      if (isDelivered || isFailed) {
        const delivStatus: DeliveryStatus = isFailed
          ? DeliveryStatus.FAILED
          : DeliveryStatus.DELIVERED;

        await prisma.delivery.create({
          data: {
            orderId:       order.id,
            salespersonId: sp1.id,
            scheduledDate: delivDate,
            deliveredAt:   isDelivered && !isFailed ? delivDate : undefined,
            status:        delivStatus,
            failureReason: isFailed ? 'OUTLET_CLOSED' : undefined,
            followUpStatus: isFailed ? 'PENDING' : 'COMPLETED',
            items: {
              create: order.items.map(item => ({
                orderItemId:     item.id,
                originalBoxes:   item.qtyBoxes,
                adjustedBoxes:   0,
                additionalBoxes: 0,
                deliveredBoxes:  isFailed ? 0 : item.qtyBoxes,
                variance:        isFailed ? item.qtyBoxes : 0,
                batchId:         batches[0].batch.id,
              })),
            },
          },
        });
      }

      // Cash record for delivered orders
      if (isDelivered && !isFailed) {
        const cashAmt = order.totalValue;
        await prisma.cashRecord.create({
          data: {
            salespersonId: sp1.id,
            recordDate:    delivDate,
            cashCollected: cashAmt,
            cashDeposited: cashAmt,
            bankDeposited: cashAmt,
            depositMethod: 'BANK',
            depositRef:    `CBE-REF-${day}-${order.orderNumber}`,
            depositDate:   delivDate,
            variance:      0,
            reconciledBy:  accUser.id,
            reconciledAt:  dateAt(day + 1, 15),
          },
        });
      }
    }

    // SP2 / OB2 — Bole route (3-4 outlets per day)
    const boleDaily = boleOutlets.slice(0, rand(3, 5));
    for (const outlet of boleDaily) {
      const orderNum = nextOrderNum();
      const existing = await prisma.order.findUnique({ where: { orderNumber: orderNum } });
      if (existing) continue;

      const isDelivered = day <= 23;
      const isFailed    = isDelivered && Math.random() < 0.06;
      const orderDate   = dateAt(day, rand(8, 11));
      const delivDate   = dateAt(day + 1, rand(7, 9));

      const orderStatus: OrderStatus = isFailed
        ? OrderStatus.FAILED
        : isDelivered
          ? OrderStatus.DELIVERED
          : OrderStatus.APPROVED;

      const orderProducts = batches.slice(0, rand(2, 4));
      const isWholesale = outlet.outletType === OutletType.WHOLESALE;
      const unitPrice = isWholesale ? 220 : 250;

      const order = await prisma.order.create({
        data: {
          orderNumber:   orderNum,
          outletId:      outlet.id,
          orderBookerId: ob2.id,
          salespersonId: sp2.id,
          routeId:       rBole.id,
          orderDate,
          deliveryDate:  delivDate,
          status:        orderStatus,
          totalBoxes:    orderProducts.length * 10,
          totalValue:    orderProducts.length * 10 * unitPrice,
          items: {
            create: orderProducts.map(({ product }) => ({
              productId:  product.id,
              qtyBoxes:   10,
              qtyPieces:  0,
              unitPrice,
              totalPrice: 10 * unitPrice,
            })),
          },
        },
        include: { items: true },
      });

      if (isDelivered || isFailed) {
        await prisma.delivery.create({
          data: {
            orderId:       order.id,
            salespersonId: sp2.id,
            scheduledDate: delivDate,
            deliveredAt:   isDelivered && !isFailed ? delivDate : undefined,
            status:        isFailed ? DeliveryStatus.FAILED : DeliveryStatus.DELIVERED,
            failureReason: isFailed ? 'CUSTOMER_UNAVAILABLE' : undefined,
            followUpStatus: isFailed ? 'PENDING' : 'COMPLETED',
            items: {
              create: order.items.map(item => ({
                orderItemId:     item.id,
                originalBoxes:   item.qtyBoxes,
                adjustedBoxes:   0,
                additionalBoxes: 0,
                deliveredBoxes:  isFailed ? 0 : item.qtyBoxes,
                variance:        isFailed ? item.qtyBoxes : 0,
                batchId:         batches[0].batch.id,
              })),
            },
          },
        });
      }

      if (isDelivered && !isFailed) {
        const cashAmt = order.totalValue;
        await prisma.cashRecord.create({
          data: {
            salespersonId: sp2.id,
            recordDate:    delivDate,
            cashCollected: cashAmt,
            cashDeposited: cashAmt,
            bankDeposited: cashAmt,
            depositMethod: 'BANK',
            depositRef:    `CBE-REF-${day}-${order.orderNumber}`,
            depositDate:   delivDate,
            variance:      0,
            reconciledBy:  accUser.id,
            reconciledAt:  dateAt(day + 1, 15),
          },
        });
      }
    }
  }

  // ── 10. Today's data (Dec 25) — active orders & morning deliveries ────────
  console.log('📅 Creating today\'s live data...');

  const today = 25;
  const todayOutlets = [...kirkosOutlets.slice(0, 4), ...boleOutlets.slice(0, 3)];

  for (const outlet of todayOutlets) {
    const isBole = outlet.routeId === rBole.id;
    const sp = isBole ? sp2 : sp1;
    const ob = isBole ? ob2 : ob1;
    const route = isBole ? rBole : rKirkos;

    const orderNum = nextOrderNum();
    const existing = await prisma.order.findUnique({ where: { orderNumber: orderNum } });
    if (existing) continue;

    const orderDate  = dateAt(today, rand(7, 10));
    const delivDate  = dateAt(today, rand(10, 14));
    const isWholesale = outlet.outletType === 'WHOLESALE';
    const unitPrice   = isWholesale ? 220 : 250;
    const orderProducts = batches.slice(0, rand(2, 4));

    // Morning deliveries already done, afternoon ones still pending
    const isAlreadyDelivered = delivDate.getHours() <= 12;

    const order = await prisma.order.create({
      data: {
        orderNumber:   orderNum,
        outletId:      outlet.id,
        orderBookerId: ob.id,
        salespersonId: sp.id,
        routeId:       route.id,
        orderDate,
        deliveryDate:  delivDate,
        status:        isAlreadyDelivered ? OrderStatus.DELIVERED : OrderStatus.APPROVED,
        totalBoxes:    orderProducts.length * 10,
        totalValue:    orderProducts.length * 10 * unitPrice,
        items: {
          create: orderProducts.map(({ product }) => ({
            productId:  product.id,
            qtyBoxes:   10,
            qtyPieces:  0,
            unitPrice,
            totalPrice: 10 * unitPrice,
          })),
        },
      },
      include: { items: true },
    });

    await prisma.delivery.create({
      data: {
        orderId:       order.id,
        salespersonId: sp.id,
        scheduledDate: delivDate,
        deliveredAt:   isAlreadyDelivered ? delivDate : undefined,
        status:        isAlreadyDelivered ? DeliveryStatus.DELIVERED : DeliveryStatus.IN_TRANSIT,
        followUpStatus: isAlreadyDelivered ? 'COMPLETED' : 'PENDING',
        items: {
          create: order.items.map(item => ({
            orderItemId:     item.id,
            originalBoxes:   item.qtyBoxes,
            adjustedBoxes:   0,
            additionalBoxes: 0,
            deliveredBoxes:  isAlreadyDelivered ? item.qtyBoxes : 0,
            variance:        0,
            batchId:         batches[0].batch.id,
          })),
        },
      },
    });

    if (isAlreadyDelivered) {
      await prisma.cashRecord.create({
        data: {
          salespersonId: sp.id,
          recordDate:    delivDate,
          cashCollected: order.totalValue,
          cashDeposited: order.totalValue,
          bankDeposited: order.totalValue,
          depositMethod: 'BANK',
          depositRef:    `CBE-TODAY-${order.orderNumber}`,
          depositDate:   delivDate,
          variance:      0,
        },
      });
    }
  }

  // Today's outlet visits
  for (const outlet of todayOutlets) {
    const isBole = outlet.routeId === rBole.id;
    const sp = isBole ? sp2 : sp1;
    await prisma.outletVisit.create({
      data: {
        outletId:    outlet.id,
        userId:      sp.id,
        visitDate:   dateAt(today, rand(8, 11)),
        isProductive: true,
        notes:       'Regular visit',
      },
    });
  }

  // ── 11. Daily Cash Summaries (proper accountant view) ────────────────────
  console.log('💰 Creating daily cash summaries...');

  const cashWorkDays = [1,2,3,4,5, 8,9,10,11,12, 15,16,17,18,19, 22,23,24];

  for (const day of cashWorkDays) {
    // SP1 daily cash summary
    const sp1DayTotal = rand(8000, 15000);
    const sp1Variance = rand(0, 1) === 0 ? 0 : rand(50, 200); // occasional small variance
    const sp1Deposited = sp1DayTotal - sp1Variance;

    await prisma.cashRecord.create({
      data: {
        salespersonId: sp1.id,
        recordDate:    dateAt(day, 17),
        cashCollected: sp1DayTotal,
        cashDeposited: sp1Deposited,
        bankDeposited: sp1Deposited,
        cashHandedOver: 0,
        depositMethod: 'BANK',
        depositRef:    `CBE-SP1-DEC${String(day).padStart(2,'0')}`,
        depositDate:   dateAt(day, 16),
        variance:      sp1Variance,
        notes:         sp1Variance > 0 ? 'Minor variance — change given to customer' : 'Full deposit',
        reconciledBy:  accUser.id,
        reconciledAt:  dateAt(day + 1, 10),
        bankDeposits: {
          create: {
            bankName:   'CBE',
            amount:     sp1Deposited,
            depositRef: `CBE-SP1-DEC${String(day).padStart(2,'0')}`,
            depositDate: dateAt(day, 16),
          },
        },
      },
    });

    // SP2 daily cash summary
    const sp2DayTotal = rand(6000, 12000);
    const sp2Variance = rand(0, 1) === 0 ? 0 : rand(50, 300);
    const sp2Deposited = sp2DayTotal - sp2Variance;

    await prisma.cashRecord.create({
      data: {
        salespersonId: sp2.id,
        recordDate:    dateAt(day, 17),
        cashCollected: sp2DayTotal,
        cashDeposited: sp2Deposited,
        bankDeposited: sp2Deposited,
        cashHandedOver: 0,
        depositMethod: pick(['BANK', 'SPLIT']) as any,
        depositRef:    `TLB-SP2-DEC${String(day).padStart(2,'0')}`,
        depositDate:   dateAt(day, 16),
        variance:      sp2Variance,
        notes:         sp2Variance > 0 ? 'Small variance noted' : 'Clean deposit',
        reconciledBy:  accUser.id,
        reconciledAt:  dateAt(day + 1, 11),
        bankDeposits: {
          create: {
            bankName:   pick(['CBE', 'TeleBirr', 'Awash Bank']),
            amount:     sp2Deposited,
            depositRef: `TLB-SP2-DEC${String(day).padStart(2,'0')}`,
            depositDate: dateAt(day, 16),
          },
        },
      },
    });
  }

  // Today's cash (SP1 morning collection, not yet reconciled)
  await prisma.cashRecord.create({
    data: {
      salespersonId: sp1.id,
      recordDate:    dateAt(25, 13),
      cashCollected: rand(4000, 7000),
      cashDeposited: 0,
      bankDeposited: 0,
      cashHandedOver: 0,
      depositMethod: 'BANK',
      variance:      0,
      notes:         'Morning collection — deposit pending',
    },
  });

  // ── 12. Salesperson Stock (Storekeeper view) ─────────────────────────────
  console.log('📦 Creating salesperson stock...');

  for (const { product, batch } of batches.slice(0, 5)) {
    await prisma.salespersonStock.upsert({
      where: { salespersonId_productId_batchId: { salespersonId: sp1.id, productId: product.id, batchId: batch.id } },
      update: {},
      create: { salespersonId: sp1.id, productId: product.id, batchId: batch.id, qtyBoxes: rand(10, 30) },
    });
    await prisma.salespersonStock.upsert({
      where: { salespersonId_productId_batchId: { salespersonId: sp2.id, productId: product.id, batchId: batch.id } },
      update: {},
      create: { salespersonId: sp2.id, productId: product.id, batchId: batch.id, qtyBoxes: rand(10, 30) },
    });
  }

  // ── 13. Full Storekeeper Data ─────────────────────────────────────────────
  console.log('🏭 Creating storekeeper GRN, GIN, stock returns...');

  // Multiple GRNs throughout December (weekly deliveries from supplier)
  const grnDays = [1, 8, 15, 22];
  const suppliers = ['Apex Confectionery PLC', 'Tika Foods PLC'];

  for (const day of grnDays) {
    for (const supplier of suppliers) {
      const grNumber = nextGrNum();
      const existingGr = await prisma.goodsReceipt.findUnique({ where: { grNumber } });
      if (!existingGr) {
        const supplierBatches = supplier === 'Apex Confectionery PLC'
          ? batches.slice(0, 5)
          : batches.slice(5, 8);

        await prisma.goodsReceipt.create({
          data: {
            grNumber,
            supplierName: supplier,
            receivedById: storeUser.id,
            date:         dateAt(day, 8, 30),
            status:       'APPROVED',
            notes:        `Weekly stock delivery — ${supplier}`,
            items: {
              create: supplierBatches.map(({ product, batch }) => ({
                productId: product.id,
                batchId:   batch.id,
                qtyBoxes:  rand(80, 150),
                unitCost:  rand(100, 190),
              })),
            },
          },
        });

        // Update inventory for each received product
        for (const { product, batch } of supplierBatches) {
          await prisma.inventory.upsert({
            where: { productId_batchId_warehouseId: { productId: product.id, batchId: batch.id, warehouseId: warehouse.id } },
            update: { qtyBoxes: { increment: rand(80, 150) } },
            create: { productId: product.id, batchId: batch.id, warehouseId: warehouse.id, qtyBoxes: rand(80, 150), receivedAt: dateAt(day, 8) },
          });
        }
      }
    }
  }

  // Weekly GINs to both salespersons
  const ginDays = [1, 8, 15, 22];
  for (const day of ginDays) {
    // GIN to SP1
    const gin = nextGinNum();
    const existingGin = await prisma.goodsIssue.findUnique({ where: { ginNumber: gin } });
    if (!existingGin) {
      await prisma.goodsIssue.create({
        data: {
          ginNumber:    gin,
          salespersonId: sp1.id,
          routeId:      rKirkos.id,
          approvedById: gmUser.id,
          warehouseId:  warehouse.id,
          date:         dateAt(day, 7, 0),
          status:       'APPROVED',
          storekeeperNote: 'Stock issued for weekly route coverage',
          items: {
            create: batches.slice(0, 5).map(({ product, batch }) => ({
              productId: product.id,
              batchId:   batch.id,
              qtyBoxes:  rand(30, 60),
            })),
          },
        },
      });
    }

    // GIN to SP2
    const gin2 = nextGinNum();
    const existingGin2 = await prisma.goodsIssue.findUnique({ where: { ginNumber: gin2 } });
    if (!existingGin2) {
      await prisma.goodsIssue.create({
        data: {
          ginNumber:    gin2,
          salespersonId: sp2.id,
          routeId:      rBole.id,
          approvedById: gmUser.id,
          warehouseId:  warehouse.id,
          date:         dateAt(day, 7, 30),
          status:       'APPROVED',
          storekeeperNote: 'Stock issued for Bole route',
          items: {
            create: batches.slice(0, 5).map(({ product, batch }) => ({
              productId: product.id,
              batchId:   batch.id,
              qtyBoxes:  rand(25, 50),
            })),
          },
        },
      });
    }

    // Pending GIN (waiting approval) — only for last week
    if (day === 22) {
      const pendingGin = nextGinNum();
      const existingPending = await prisma.goodsIssue.findUnique({ where: { ginNumber: pendingGin } });
      if (!existingPending) {
        await prisma.goodsIssue.create({
          data: {
            ginNumber:    pendingGin,
            salespersonId: sp1.id,
            routeId:      rKirkos.id,
            warehouseId:  warehouse.id,
            date:         dateAt(24, 16, 0),
            status:       'PENDING',
            storekeeperNote: 'Prepared and ready — awaiting GM approval',
            items: {
              create: batches.slice(0, 4).map(({ product, batch }) => ({
                productId: product.id,
                batchId:   batch.id,
                qtyBoxes:  rand(20, 40),
              })),
            },
          },
        });
      }
    }
  }

  // Stock Returns from SP1 (end of week returns)
  const returnDays = [5, 12, 19];
  for (const day of returnDays) {
    const retNumber = nextReturnNum();
    const existingRet = await prisma.stockReturn.findUnique({ where: { returnNumber: retNumber } });
    if (!existingRet) {
      await prisma.stockReturn.create({
        data: {
          returnNumber:  retNumber,
          salespersonId: sp1.id,
          status:        day === 19 ? 'PENDING' : 'CONFIRMED',
          warehouseId:   warehouse.id,
          storekeperId:  storeUser.id,
          spNote:        'End of week unsold stock return',
          storekeeperNote: day === 19 ? undefined : 'Goods received in good condition',
          reviewedById:  day === 19 ? undefined : storeUser.id,
          reviewedAt:    day === 19 ? undefined : dateAt(day, 14),
          createdAt:     dateAt(day, 13),
          items: {
            create: batches.slice(0, 3).map(({ product }) => ({
              productId:    product.id,
              requestedQty: rand(5, 15),
              confirmedQty: day === 19 ? undefined : rand(5, 15),
            })),
          },
        },
      });
    }
  }

  // Update warehouse inventory to realistic end-of-month levels
  for (const { product, batch } of batches) {
    await prisma.inventory.upsert({
      where: { productId_batchId_warehouseId: { productId: product.id, batchId: batch.id, warehouseId: warehouse.id } },
      update: { qtyBoxes: rand(120, 300), qtyPieces: rand(5000, 15000) },
      create: { productId: product.id, batchId: batch.id, warehouseId: warehouse.id, qtyBoxes: rand(120, 300), qtyPieces: rand(5000, 15000), receivedAt: dateAt(1, 8) },
    });
  }

  // ── 14. Outlet Visits (Order Booker view) ─────────────────────────────────
  console.log('🚶 Creating outlet visits...');

  for (const day of [1,2,3,4,5,8,9,10,11,12,15,16,17,18,19,22,23,24]) {
    for (const outlet of kirkosOutlets.slice(0, 5)) {
      const existing = await prisma.outletVisit.findFirst({
        where: { outletId: outlet.id, userId: ob1.id, visitDate: { gte: dateAt(day, 0), lt: dateAt(day + 1, 0) } },
      });
      if (!existing) {
        await prisma.outletVisit.create({
          data: { outletId: outlet.id, userId: ob1.id, visitDate: dateAt(day, rand(8, 12)), isProductive: Math.random() > 0.2 },
        });
      }
    }
    for (const outlet of boleOutlets.slice(0, 4)) {
      const existing = await prisma.outletVisit.findFirst({
        where: { outletId: outlet.id, userId: ob2.id, visitDate: { gte: dateAt(day, 0), lt: dateAt(day + 1, 0) } },
      });
      if (!existing) {
        await prisma.outletVisit.create({
          data: { outletId: outlet.id, userId: ob2.id, visitDate: dateAt(day, rand(8, 12)), isProductive: Math.random() > 0.2 },
        });
      }
    }
  }

  // ── 14. Stock Alerts (Storekeeper view) ───────────────────────────────────
  console.log('⚠️  Creating stock alerts...');

  for (const { product, batch } of batches.slice(0, 2)) {
    const existing = await prisma.stockAlert.findFirst({ where: { salespersonId: sp1.id, productId: product.id, isResolved: false } });
    if (!existing) {
      await prisma.stockAlert.create({
        data: { salespersonId: sp1.id, productId: product.id, currentBoxes: 5, minimumBoxes: 10, isResolved: false },
      });
    }
  }

  // ── 15. KPI Targets ───────────────────────────────────────────────────────
  console.log('🎯 Creating KPI targets...');
  console.log('🎯 Creating KPI targets...');
  const kpiRoles = [UserRole.SALES_PERSON, UserRole.ORDER_BOOKER];
  for (const role of kpiRoles) {
    const existing = await prisma.kpiTarget.findFirst({ where: { userRole: role, userId: null } });
    if (!existing) {
      await prisma.kpiTarget.create({
        data: {
          userRole:        role,
          visitTarget:     20,
          productiveTarget: 15,
          avgOrderTarget:  5000,
          effectiveFrom:   dateAt(1),
          createdBy:       gmUser.id,
        },
      });
    }
  }

  console.log('\n✅ Demo data seed complete!');
  console.log('');
  console.log('📊 Summary:');
  console.log('   4 territories (Kirkos, Bole, Yeka, Akaki)');
  console.log('   4 routes in Addis Ababa');
  console.log('   1 warehouse (Akaki Kality)');
  console.log('   8 users (GM, 2 SP, 2 OB, ACC, Store, Admin)');
  console.log('   2 brands, 8 products');
  console.log('   18 outlets across Addis Ababa');
  console.log('   19 working days of orders (Dec 1–25)');
  console.log('');
  console.log('🔑 Login credentials (Password: Password123!)');
  console.log('   gm@stika.com    — General Manager');
  console.log('   sp1@stika.com   — Sales Person (Kirkos route)');
  console.log('   sp2@stika.com   — Sales Person (Bole route)');
  console.log('   ob1@stika.com   — Order Booker (Kirkos route)');
  console.log('   ob2@stika.com   — Order Booker (Bole route)');
  console.log('   acc@stika.com   — Accountant');
  console.log('   store@stika.com — Storekeeper');
  console.log('   admin@stika.com — System Admin (Password: stika#123456)');
}

main()
  .catch(e => { console.error(e); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
