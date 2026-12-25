/**
 * STIKA DMS — Full Demo Seed
 * Addis Ababa, December 1–25 2026
 * Run: npx ts-node prisma/demo-seed.ts
 */

import { PrismaClient, UserRole, OrderStatus, DeliveryStatus, OutletType, OutletStatus } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

function dateAt(day: number, hour = 9, minute = 0) {
  return new Date(2026, 11, day, hour, minute, 0);
}
function rand(min: number, max: number) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}
function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

let orderSeq  = 1;
let ginSeq    = 1;
let grSeq     = 1;
let returnSeq = 1;

function nextOrder()  { return `ORD-DEC-${String(orderSeq++).padStart(4,'0')}`; }
function nextGin()    { return `GIN-DEC-${String(ginSeq++).padStart(4,'0')}`; }
function nextGr()     { return `GRN-DEC-${String(grSeq++).padStart(4,'0')}`; }
function nextReturn() { return `RTN-DEC-${String(returnSeq++).padStart(4,'0')}`; }

// All 25 December days
const ALL_DAYS = Array.from({ length: 25 }, (_, i) => i + 1);
// Working days (excluding Sundays: 6, 13, 20)
const WORK_DAYS = ALL_DAYS.filter(d => ![6, 13, 20].includes(d));

async function main() {
  console.log('🌱 STIKA DMS — Full December Demo Seed\n');

  const pw      = await bcrypt.hash('Password123!', 12);
  const adminPw = await bcrypt.hash('stika#123456', 12);

  // ── 1. Territories ────────────────────────────────────────────────────────
  console.log('📍 Territories & Routes...');
  const tKirkos = await prisma.territory.upsert({ where: { name: 'Kirkos'  }, update: {}, create: { name: 'Kirkos',  region: 'Addis Ababa' } });
  const tBole   = await prisma.territory.upsert({ where: { name: 'Bole'    }, update: {}, create: { name: 'Bole',    region: 'Addis Ababa' } });
  const tYeka   = await prisma.territory.upsert({ where: { name: 'Yeka'    }, update: {}, create: { name: 'Yeka',    region: 'Addis Ababa' } });
  const tAkaki  = await prisma.territory.upsert({ where: { name: 'Akaki'   }, update: {}, create: { name: 'Akaki',   region: 'Addis Ababa' } });

  const rKirkos = await prisma.route.upsert({ where: { routeCode: 'RT-001' }, update: {}, create: { routeCode: 'RT-001', name: 'Kirkos Central',  territoryId: tKirkos.id } });
  const rBole   = await prisma.route.upsert({ where: { routeCode: 'RT-002' }, update: {}, create: { routeCode: 'RT-002', name: 'Bole Road',        territoryId: tBole.id   } });
  const rYeka   = await prisma.route.upsert({ where: { routeCode: 'RT-003' }, update: {}, create: { routeCode: 'RT-003', name: 'Yeka Heights',     territoryId: tYeka.id   } });
  const rAkaki  = await prisma.route.upsert({ where: { routeCode: 'RT-004' }, update: {}, create: { routeCode: 'RT-004', name: 'Akaki Kality',     territoryId: tAkaki.id  } });

  // ── 2. Warehouse ──────────────────────────────────────────────────────────
  console.log('🏭 Warehouse...');
  const warehouse = await prisma.warehouse.upsert({
    where:  { code: 'WH-001' },
    update: {},
    create: { code: 'WH-001', name: 'Main Warehouse — Akaki Kality', location: 'Akaki Kality, Addis Ababa' },
  });

  // ── 3. Users ──────────────────────────────────────────────────────────────
  console.log('👥 Users...');

  const admin = await prisma.user.upsert({ where: { email: 'admin@stika.com'  }, update: {}, create: { employeeCode: 'ADMIN-001', name: 'System Admin',    email: 'admin@stika.com',  passwordHash: adminPw, role: UserRole.SYSTEM_ADMIN     } });
  const gm    = await prisma.user.upsert({ where: { email: 'gm@stika.com'     }, update: {}, create: { employeeCode: 'EMP-001',   name: 'Abebe Girma',    email: 'gm@stika.com',     passwordHash: pw,      role: UserRole.GENERAL_MANAGER  } });
  const sp1   = await prisma.user.upsert({ where: { email: 'sp1@stika.com'    }, update: { routeId: rKirkos.id }, create: { employeeCode: 'EMP-002', name: 'Kebede Tadesse', email: 'sp1@stika.com',   passwordHash: pw, role: UserRole.SALES_PERSON,   routeId: rKirkos.id } });
  const sp2   = await prisma.user.upsert({ where: { email: 'sp2@stika.com'    }, update: { routeId: rBole.id   }, create: { employeeCode: 'EMP-006', name: 'Yonas Tesfaye',  email: 'sp2@stika.com',   passwordHash: pw, role: UserRole.SALES_PERSON,   routeId: rBole.id   } });
  const ob1   = await prisma.user.upsert({ where: { email: 'ob1@stika.com'    }, update: { routeId: rKirkos.id }, create: { employeeCode: 'EMP-003', name: 'Tigist Bekele',  email: 'ob1@stika.com',   passwordHash: pw, role: UserRole.ORDER_BOOKER,   routeId: rKirkos.id } });
  const ob2   = await prisma.user.upsert({ where: { email: 'ob2@stika.com'    }, update: { routeId: rBole.id   }, create: { employeeCode: 'EMP-007', name: 'Hana Mulugeta',  email: 'ob2@stika.com',   passwordHash: pw, role: UserRole.ORDER_BOOKER,   routeId: rBole.id   } });
  const acc   = await prisma.user.upsert({ where: { email: 'acc@stika.com'    }, update: {}, create: { employeeCode: 'EMP-004',   name: 'Meron Hailu',    email: 'acc@stika.com',    passwordHash: pw,      role: UserRole.ACCOUNTANT       } });
  const store = await prisma.user.upsert({ where: { email: 'store@stika.com'  }, update: {}, create: { employeeCode: 'EMP-005',   name: 'Dawit Alemu',    email: 'store@stika.com',  passwordHash: pw,      role: UserRole.STOREKEEPER      } });

  await prisma.userWarehouse.upsert({
    where:  { userId_warehouseId: { userId: store.id, warehouseId: warehouse.id } },
    update: {},
    create: { userId: store.id, warehouseId: warehouse.id, isPrimary: true },
  });

  // ── 4. Brands & Products ──────────────────────────────────────────────────
  console.log('🍬 Brands & Products...');

  const apex = await prisma.brand.upsert({ where: { name: 'Apex Confectionery' }, update: {}, create: { name: 'Apex Confectionery', manufacturer: 'Apex Confectionery PLC' } });
  const tika = await prisma.brand.upsert({ where: { name: 'Tika Foods'         }, update: {}, create: { name: 'Tika Foods',         manufacturer: 'Tika Foods PLC'         } });

  const productDefs = [
    { brandId: apex.id, sku: 'APX-CHOC-MILK', name: 'Apex Chocolate', flavor: 'Milk Chocolate',  purchase: 180, wholesale: 220, retail: 250 },
    { brandId: apex.id, sku: 'APX-CHOC-DARK', name: 'Apex Chocolate', flavor: 'Dark Chocolate',  purchase: 190, wholesale: 230, retail: 260 },
    { brandId: apex.id, sku: 'APX-CAND-STRW', name: 'Apex Candy',     flavor: 'Strawberry',      purchase: 120, wholesale: 150, retail: 180 },
    { brandId: apex.id, sku: 'APX-CAND-MANG', name: 'Apex Candy',     flavor: 'Mango',           purchase: 120, wholesale: 150, retail: 180 },
    { brandId: apex.id, sku: 'APX-WAF-VAN',   name: 'Apex Wafer',     flavor: 'Vanilla',         purchase: 140, wholesale: 170, retail: 200 },
    { brandId: tika.id, sku: 'TKA-BIS-PLN',   name: 'Tika Biscuit',   flavor: 'Plain',           purchase: 100, wholesale: 130, retail: 160 },
    { brandId: tika.id, sku: 'TKA-BIS-CHOC',  name: 'Tika Biscuit',   flavor: 'Chocolate',       purchase: 110, wholesale: 140, retail: 170 },
    { brandId: tika.id, sku: 'TKA-GUM-MINT',  name: 'Tika Gum',       flavor: 'Spearmint',       purchase:  80, wholesale: 100, retail: 130 },
  ];

  const products = [];
  for (const pd of productDefs) {
    const p = await prisma.product.upsert({ where: { sku: pd.sku }, update: {}, create: { brandId: pd.brandId, sku: pd.sku, name: pd.name, flavor: pd.flavor } });
    const existing = await prisma.skuConfig.findUnique({ where: { productId: p.id } });
    if (!existing) {
      await prisma.skuConfig.create({ data: { productId: p.id, piecesPerBox: 100, boxesPerCarton: 12, purchasePrice: pd.purchase, uom: 'Box', minimumBoxes: 10 } });
      await prisma.productPriceTier.createMany({
        data: [
          { productId: p.id, tier: 'WHOLESALE', price: pd.wholesale },
          { productId: p.id, tier: 'RETAIL',    price: pd.retail    },
        ],
        skipDuplicates: true,
      });
    }
    products.push({ ...p, purchase: pd.purchase, wholesale: pd.wholesale, retail: pd.retail });
  }

  // ── 5. Batches ────────────────────────────────────────────────────────────
  console.log('📦 Batches...');
  const batches: Array<{ product: typeof products[0], batch: { id: string } }> = [];
  for (const product of products) {
    const batch = await prisma.batch.upsert({
      where:  { productId_batchNumber: { productId: product.id, batchNumber: `BATCH-${product.sku}-DEC26` } },
      update: {},
      create: { productId: product.id, batchNumber: `BATCH-${product.sku}-DEC26`, mfgDate: new Date(2026, 10, 1), expiryDate: new Date(2027, 10, 1) },
    });
    batches.push({ product, batch });
  }

  // ── 6. Landmarks ──────────────────────────────────────────────────────────
  const landmarkDefs = [
    { name: 'Kirkos',    code: 'KA' }, { name: 'Bole',   code: 'BO' },
    { name: 'Yeka',      code: 'YK' }, { name: 'Akaki',  code: 'AK' },
    { name: 'Merkato',   code: 'MK' }, { name: 'Piazza', code: 'PZ' },
    { name: 'Megenagna', code: 'MG' },
  ];
  for (const ld of landmarkDefs) {
    await prisma.landmark.upsert({ where: { code: ld.code }, update: {}, create: { name: ld.name, code: ld.code, nextSeq: 10 } });
  }

  // ── 7. Outlets ────────────────────────────────────────────────────────────
  console.log('🏪 Outlets...');
  type OutletDef = { outletCode: string; name: string; ownerName: string; phone: string; address: string; landmark: string; gpsLat: number; gpsLng: number; routeId: string; outletType: OutletType };
  const outletDefs: OutletDef[] = [
    { outletCode: 'KA-001', name: 'Meseret Mini Market',   ownerName: 'Meseret Alemu',   phone: '0911001001', address: 'Kirkos, near St. Gabriel',    landmark: 'Kirkos',    gpsLat: 9.0208, gpsLng: 38.7574, routeId: rKirkos.id, outletType: OutletType.MINIMARKET  },
    { outletCode: 'KA-002', name: 'Biruk Wholesale',       ownerName: 'Biruk Haile',     phone: '0911001002', address: 'Kirkos, Merkato area',         landmark: 'Merkato',   gpsLat: 9.0352, gpsLng: 38.7469, routeId: rKirkos.id, outletType: OutletType.WHOLESALE   },
    { outletCode: 'KA-003', name: 'Eden Supermarket',      ownerName: 'Eden Tesfaye',    phone: '0911001003', address: 'Arat Kilo, Addis Ababa',       landmark: 'Kirkos',    gpsLat: 9.0337, gpsLng: 38.7640, routeId: rKirkos.id, outletType: OutletType.SUPERMARKET },
    { outletCode: 'KA-004', name: 'Selam Retail Shop',     ownerName: 'Selam Girma',     phone: '0911001004', address: 'Piazza, Addis Ababa',          landmark: 'Piazza',    gpsLat: 9.0368, gpsLng: 38.7527, routeId: rKirkos.id, outletType: OutletType.RETAIL      },
    { outletCode: 'KA-005', name: 'Teshome General Store', ownerName: 'Teshome Bekele',  phone: '0911001005', address: 'Teklehaimanot, Addis Ababa',   landmark: 'Kirkos',    gpsLat: 9.0310, gpsLng: 38.7510, routeId: rKirkos.id, outletType: OutletType.RETAIL      },
    { outletCode: 'KA-006', name: 'Almaz Mini Market',     ownerName: 'Almaz Desta',     phone: '0911001006', address: 'Lideta, Addis Ababa',          landmark: 'Kirkos',    gpsLat: 9.0180, gpsLng: 38.7430, routeId: rKirkos.id, outletType: OutletType.MINIMARKET  },
    { outletCode: 'KA-007', name: 'Habtamu Wholesale',     ownerName: 'Habtamu Kebede',  phone: '0911001007', address: 'Merkato, Addis Ababa',         landmark: 'Merkato',   gpsLat: 9.0370, gpsLng: 38.7450, routeId: rKirkos.id, outletType: OutletType.WHOLESALE   },
    { outletCode: 'KA-008', name: 'Tsion Supermarket',     ownerName: 'Tsion Worku',     phone: '0911001008', address: 'Mexico, Addis Ababa',          landmark: 'Kirkos',    gpsLat: 9.0280, gpsLng: 38.7480, routeId: rKirkos.id, outletType: OutletType.SUPERMARKET },
    { outletCode: 'BO-001', name: 'Bole Mini Mart',        ownerName: 'Rahel Mekonen',   phone: '0911002001', address: 'Bole Road, near Airport',      landmark: 'Bole',      gpsLat: 8.9969, gpsLng: 38.7987, routeId: rBole.id,   outletType: OutletType.MINIMARKET  },
    { outletCode: 'BO-002', name: 'CMC Superstore',        ownerName: 'Girma Tadesse',   phone: '0911002002', address: 'CMC, Addis Ababa',             landmark: 'Megenagna', gpsLat: 9.0127, gpsLng: 38.8201, routeId: rBole.id,   outletType: OutletType.SUPERMARKET },
    { outletCode: 'BO-003', name: 'Friendship Retail',     ownerName: 'Hiwot Assefa',    phone: '0911002003', address: 'Friendship area',              landmark: 'Bole',      gpsLat: 8.9910, gpsLng: 38.7890, routeId: rBole.id,   outletType: OutletType.RETAIL      },
    { outletCode: 'BO-004', name: 'Atlas Wholesale',       ownerName: 'Solomon Worku',   phone: '0911002004', address: 'Atlas area, Addis Ababa',      landmark: 'Bole',      gpsLat: 9.0050, gpsLng: 38.8100, routeId: rBole.id,   outletType: OutletType.WHOLESALE   },
    { outletCode: 'BO-005', name: 'Sarbet Mini Market',    ownerName: 'Bethlehem Yosef', phone: '0911002005', address: 'Sarbet, Addis Ababa',          landmark: 'Bole',      gpsLat: 8.9850, gpsLng: 38.7730, routeId: rBole.id,   outletType: OutletType.MINIMARKET  },
    { outletCode: 'BO-006', name: 'Megenagna General',     ownerName: 'Tesfaye Worku',   phone: '0911002006', address: 'Megenagna, Addis Ababa',       landmark: 'Megenagna', gpsLat: 9.0200, gpsLng: 38.8250, routeId: rBole.id,   outletType: OutletType.RETAIL      },
    { outletCode: 'BO-007', name: 'Gerji Mini Market',     ownerName: 'Yeshi Alemu',     phone: '0911002007', address: 'Gerji, Addis Ababa',           landmark: 'Bole',      gpsLat: 9.0080, gpsLng: 38.8350, routeId: rBole.id,   outletType: OutletType.MINIMARKET  },
    { outletCode: 'YK-001', name: 'Yeka Heights Shop',     ownerName: 'Mulunesh Hailu',  phone: '0911003001', address: 'Yeka, Addis Ababa',            landmark: 'Yeka',      gpsLat: 9.0450, gpsLng: 38.8300, routeId: rYeka.id,   outletType: OutletType.RETAIL      },
    { outletCode: 'YK-002', name: 'Kotebe Mini Market',    ownerName: 'Daniel Fekadu',   phone: '0911003002', address: 'Kotebe, Addis Ababa',          landmark: 'Yeka',      gpsLat: 9.0530, gpsLng: 38.8420, routeId: rYeka.id,   outletType: OutletType.MINIMARKET  },
    { outletCode: 'AK-001', name: 'Kality Retail',         ownerName: 'Kebede Mamo',     phone: '0911004001', address: 'Akaki Kality, Addis Ababa',   landmark: 'Akaki',     gpsLat: 8.9270, gpsLng: 38.7980, routeId: rAkaki.id,  outletType: OutletType.RETAIL      },
    { outletCode: 'AK-002', name: 'Lebu Mini Market',      ownerName: 'Tigist Mamo',     phone: '0911004002', address: 'Lebu, Addis Ababa',            landmark: 'Akaki',     gpsLat: 8.9150, gpsLng: 38.7850, routeId: rAkaki.id,  outletType: OutletType.MINIMARKET  },
    { outletCode: 'AK-003', name: 'Kality Wholesale',      ownerName: 'Girma Mamo',      phone: '0911004003', address: 'Kality Industrial, Addis',    landmark: 'Akaki',     gpsLat: 8.9200, gpsLng: 38.8000, routeId: rAkaki.id,  outletType: OutletType.WHOLESALE   },
  ];

  const outlets: Array<{ id: string; routeId: string; outletType: string }> = [];
  for (const od of outletDefs) {
    const o = await prisma.outlet.upsert({ where: { outletCode: od.outletCode }, update: {}, create: { ...od, status: OutletStatus.ACTIVE, sequence: outlets.length + 1 } });
    outlets.push(o);
  }

  const kirkosOutlets = outlets.filter(o => o.routeId === rKirkos.id);
  const boleOutlets   = outlets.filter(o => o.routeId === rBole.id);

  // ── 8. Storekeeper: GRN (every Monday + Dec 1) ───────────────────────────
  console.log('📥 GRN (Goods Receipts)...');
  const grnDays = [1, 7, 8, 14, 15, 21, 22];
  for (const day of grnDays) {
    for (const supplier of ['Apex Confectionery PLC', 'Tika Foods PLC']) {
      const grn = nextGr();
      const exist = await prisma.goodsReceipt.findUnique({ where: { grNumber: grn } });
      if (exist) continue;
      const supplierBatches = supplier === 'Apex Confectionery PLC' ? batches.slice(0, 5) : batches.slice(5);
      await prisma.goodsReceipt.create({
        data: {
          grNumber:     grn,
          supplierName: supplier,
          receivedById: store.id,
          date:         dateAt(day, 8, 30),
          status:       'APPROVED',
          notes:        `Weekly delivery — ${supplier}`,
          items: {
            create: supplierBatches.map(({ product, batch }) => ({
              productId: product.id,
              batchId:   batch.id,
              qtyBoxes:  rand(100, 200),
              unitCost:  product.purchase,
            })),
          },
        },
      });
    }
  }

  // ── 9. Inventory (warehouse stock) ───────────────────────────────────────
  console.log('🗄️  Warehouse Inventory...');
  for (const { product, batch } of batches) {
    await prisma.inventory.upsert({
      where:  { productId_batchId_warehouseId: { productId: product.id, batchId: batch.id, warehouseId: warehouse.id } },
      update: { qtyBoxes: rand(150, 400), qtyPieces: rand(10000, 30000) },
      create: { productId: product.id, batchId: batch.id, warehouseId: warehouse.id, qtyBoxes: rand(150, 400), qtyPieces: rand(10000, 30000), receivedAt: dateAt(1, 8) },
    });
  }

  // ── 10. GINs (every Monday + Dec 1 to both SPs) ───────────────────────────
  console.log('📤 GIN (Goods Issue Notes)...');
  const ginDays = [1, 7, 8, 14, 15, 21, 22];
  for (const day of ginDays) {
    for (const [sp, route] of [[sp1, rKirkos], [sp2, rBole]] as const) {
      const gin = nextGin();
      const exist = await prisma.goodsIssue.findUnique({ where: { ginNumber: gin } });
      if (exist) continue;
      await prisma.goodsIssue.create({
        data: {
          ginNumber:       gin,
          salespersonId:   sp.id,
          routeId:         route.id,
          approvedById:    gm.id,
          warehouseId:     warehouse.id,
          date:            dateAt(day, 7, 0),
          status:          'APPROVED',
          storekeeperNote: `Weekly stock issue to ${sp.name}`,
          items: {
            create: batches.slice(0, 6).map(({ product, batch }) => ({
              productId: product.id,
              batchId:   batch.id,
              qtyBoxes:  rand(30, 60),
            })),
          },
        },
      });
    }
  }

  // Pending GIN (today — awaiting approval)
  const pendingGin = nextGin();
  const existPending = await prisma.goodsIssue.findUnique({ where: { ginNumber: pendingGin } });
  if (!existPending) {
    await prisma.goodsIssue.create({
      data: {
        ginNumber:       pendingGin,
        salespersonId:   sp1.id,
        routeId:         rKirkos.id,
        warehouseId:     warehouse.id,
        date:            dateAt(25, 7, 30),
        status:          'PENDING',
        storekeeperNote: 'Stock prepared — awaiting GM approval',
        items: {
          create: batches.slice(0, 5).map(({ product, batch }) => ({
            productId: product.id, batchId: batch.id, qtyBoxes: rand(20, 40),
          })),
        },
      },
    });
  }

  // ── 11. Salesperson Stock ─────────────────────────────────────────────────
  console.log('🚐 Salesperson Stock...');
  for (const { product, batch } of batches.slice(0, 6)) {
    for (const sp of [sp1, sp2]) {
      await prisma.salespersonStock.upsert({
        where:  { salespersonId_productId_batchId: { salespersonId: sp.id, productId: product.id, batchId: batch.id } },
        update: { qtyBoxes: rand(15, 45) },
        create: { salespersonId: sp.id, productId: product.id, batchId: batch.id, qtyBoxes: rand(15, 45) },
      });
    }
  }

  // Stock alerts for low stock items
  for (const { product } of batches.slice(0, 2)) {
    const exist = await prisma.stockAlert.findFirst({ where: { salespersonId: sp1.id, productId: product.id, isResolved: false } });
    if (!exist) {
      await prisma.stockAlert.create({
        data: { salespersonId: sp1.id, productId: product.id, currentBoxes: rand(3, 8), minimumBoxes: 10, isResolved: false },
      });
    }
  }

  // ── 12. Stock Returns ─────────────────────────────────────────────────────
  console.log('↩️  Stock Returns...');
  const returnDays = [5, 7, 12, 14, 19, 21, 24];
  for (const day of returnDays) {
    const retNum = nextReturn();
    const exist  = await prisma.stockReturn.findUnique({ where: { returnNumber: retNum } });
    if (exist) continue;
    const isConfirmed = day < 24;
    await prisma.stockReturn.create({
      data: {
        returnNumber:    retNum,
        salespersonId:   day % 2 === 0 ? sp2.id : sp1.id,
        status:          isConfirmed ? 'CONFIRMED' : 'PENDING',
        warehouseId:     warehouse.id,
        storekeperId:    store.id,
        spNote:          'End of week unsold stock return',
        storekeeperNote: isConfirmed ? 'Received and counted — all correct' : undefined,
        reviewedById:    isConfirmed ? store.id : undefined,
        reviewedAt:      isConfirmed ? dateAt(day, 14) : undefined,
        createdAt:       dateAt(day, 13),
        items: {
          create: batches.slice(0, 3).map(({ product }) => ({
            productId:    product.id,
            requestedQty: rand(5, 20),
            confirmedQty: isConfirmed ? rand(5, 20) : undefined,
          })),
        },
      },
    });
  }

  // ── 13. Orders, Deliveries, Cash — all 25 days ───────────────────────────
  console.log('📋 Orders, Deliveries & Cash for all 25 days...');

  for (const day of ALL_DAYS) {
    const isSunday  = [6, 13, 20].includes(day);
    const isToday   = day === 25;
    const isFriday  = [5, 12, 19].includes(day);  // half day
    const maxOrders = isSunday ? 1 : isFriday ? 3 : rand(4, 7);

    // ── Kirkos route (SP1 + OB1) ──
    const kirkosDaily = isSunday ? kirkosOutlets.slice(0, 1) : kirkosOutlets.slice(0, maxOrders);
    for (const outlet of kirkosDaily) {
      const orderNum = nextOrder();
      const exist    = await prisma.order.findUnique({ where: { orderNumber: orderNum } });
      if (exist) continue;

      const isWholesale = outlet.outletType === 'WHOLESALE';
      const unitPrice   = isWholesale ? 220 : 250;
      const orderProds  = batches.slice(0, rand(2, 5));
      const qtyBoxes    = rand(8, 20);
      const orderDate   = dateAt(day, rand(7, 11));
      const delivDate   = isToday ? dateAt(day, rand(10, 15)) : dateAt(day, rand(13, 17));

      // Today: some delivered, some in transit. Past: mostly delivered, ~8% failed
      const isFailed    = !isToday && Math.random() < 0.08;
      const isDelivered = !isToday && !isFailed;
      const isInTransit = isToday && Math.random() > 0.4;

      const status: OrderStatus = isFailed ? OrderStatus.FAILED
        : isDelivered ? OrderStatus.DELIVERED
        : isInTransit ? OrderStatus.APPROVED
        : OrderStatus.APPROVED;

      const order = await prisma.order.create({
        data: {
          orderNumber:   orderNum,
          outletId:      outlet.id,
          orderBookerId: ob1.id,
          salespersonId: sp1.id,
          routeId:       rKirkos.id,
          orderDate,
          deliveryDate:  delivDate,
          status,
          totalBoxes:    orderProds.length * qtyBoxes,
          totalValue:    orderProds.length * qtyBoxes * unitPrice,
          items: {
            create: orderProds.map(({ product }) => ({
              productId: product.id, qtyBoxes, qtyPieces: 0,
              unitPrice, totalPrice: qtyBoxes * unitPrice,
            })),
          },
        },
        include: { items: true },
      });

      // Delivery
      const delivStatus: DeliveryStatus = isFailed ? DeliveryStatus.FAILED
        : isDelivered ? DeliveryStatus.DELIVERED
        : isInTransit ? DeliveryStatus.IN_TRANSIT
        : DeliveryStatus.PENDING;

      await prisma.delivery.create({
        data: {
          orderId:        order.id,
          salespersonId:  sp1.id,
          scheduledDate:  delivDate,
          deliveredAt:    isDelivered ? delivDate : undefined,
          status:         delivStatus,
          failureReason:  isFailed ? pick(['OUTLET_CLOSED','CUSTOMER_UNAVAILABLE','INSUFFICIENT_CASH']) as any : undefined,
          followUpStatus: isFailed ? 'PENDING' : isDelivered ? 'COMPLETED' : 'PENDING',
          items: {
            create: order.items.map(item => ({
              orderItemId:    item.id,
              originalBoxes:  item.qtyBoxes,
              adjustedBoxes:  0,
              additionalBoxes: 0,
              deliveredBoxes: isDelivered ? item.qtyBoxes : 0,
              variance:       isFailed ? item.qtyBoxes : 0,
              batchId:        batches[0].batch.id,
            })),
          },
        },
      });

      // Cash record for delivered orders
      if (isDelivered) {
        const variance = Math.random() < 0.1 ? rand(50, 300) : 0;
        await prisma.cashRecord.create({
          data: {
            salespersonId: sp1.id,
            recordDate:    delivDate,
            cashCollected: order.totalValue,
            cashDeposited: order.totalValue - variance,
            bankDeposited: order.totalValue - variance,
            cashHandedOver: 0,
            depositMethod: pick(['BANK','BANK','BANK','SPLIT']) as any,
            depositRef:    `CBE-SP1-D${day}-${order.orderNumber}`,
            depositDate:   delivDate,
            variance,
            notes:          variance > 0 ? 'Minor variance — change to customer' : 'Full deposit',
            reconciledBy:  acc.id,
            reconciledAt:  dateAt(day + 1, 10),
            bankDeposits: {
              create: {
                bankName:   pick(['CBE', 'Awash Bank', 'Dashen Bank']),
                amount:     order.totalValue - variance,
                depositRef: `CBE-SP1-D${day}-${order.orderNumber}`,
                depositDate: delivDate,
              },
            },
          },
        });
      }

      // Outlet visit
      await prisma.outletVisit.create({
        data: {
          outletId:     outlet.id,
          userId:       ob1.id,
          visitDate:    orderDate,
          isProductive: !isFailed,
          notes:        isFailed ? 'Outlet visited but delivery failed' : 'Productive visit',
        },
      });
    }

    // ── Bole route (SP2 + OB2) ──
    const boleDaily = isSunday ? boleOutlets.slice(0, 1) : boleOutlets.slice(0, Math.max(1, maxOrders - 1));
    for (const outlet of boleDaily) {
      const orderNum = nextOrder();
      const exist    = await prisma.order.findUnique({ where: { orderNumber: orderNum } });
      if (exist) continue;

      const isWholesale = outlet.outletType === 'WHOLESALE';
      const unitPrice   = isWholesale ? 220 : 250;
      const orderProds  = batches.slice(0, rand(2, 4));
      const qtyBoxes    = rand(8, 18);
      const orderDate   = dateAt(day, rand(7, 11));
      const delivDate   = isToday ? dateAt(day, rand(10, 15)) : dateAt(day, rand(13, 17));

      const isFailed    = !isToday && Math.random() < 0.06;
      const isDelivered = !isToday && !isFailed;
      const isInTransit = isToday && Math.random() > 0.5;

      const status: OrderStatus = isFailed ? OrderStatus.FAILED
        : isDelivered ? OrderStatus.DELIVERED
        : OrderStatus.APPROVED;

      const order = await prisma.order.create({
        data: {
          orderNumber:   orderNum,
          outletId:      outlet.id,
          orderBookerId: ob2.id,
          salespersonId: sp2.id,
          routeId:       rBole.id,
          orderDate,
          deliveryDate:  delivDate,
          status,
          totalBoxes:    orderProds.length * qtyBoxes,
          totalValue:    orderProds.length * qtyBoxes * unitPrice,
          items: {
            create: orderProds.map(({ product }) => ({
              productId: product.id, qtyBoxes, qtyPieces: 0,
              unitPrice, totalPrice: qtyBoxes * unitPrice,
            })),
          },
        },
        include: { items: true },
      });

      const delivStatus: DeliveryStatus = isFailed ? DeliveryStatus.FAILED
        : isDelivered ? DeliveryStatus.DELIVERED
        : isInTransit ? DeliveryStatus.IN_TRANSIT
        : DeliveryStatus.PENDING;

      await prisma.delivery.create({
        data: {
          orderId:        order.id,
          salespersonId:  sp2.id,
          scheduledDate:  delivDate,
          deliveredAt:    isDelivered ? delivDate : undefined,
          status:         delivStatus,
          failureReason:  isFailed ? pick(['OUTLET_CLOSED','CUSTOMER_UNAVAILABLE','PRICE_ISSUE']) as any : undefined,
          followUpStatus: isFailed ? 'PENDING' : isDelivered ? 'COMPLETED' : 'PENDING',
          items: {
            create: order.items.map(item => ({
              orderItemId:    item.id,
              originalBoxes:  item.qtyBoxes,
              adjustedBoxes:  0,
              additionalBoxes: 0,
              deliveredBoxes: isDelivered ? item.qtyBoxes : 0,
              variance:       isFailed ? item.qtyBoxes : 0,
              batchId:        batches[0].batch.id,
            })),
          },
        },
      });

      if (isDelivered) {
        const variance = Math.random() < 0.1 ? rand(50, 200) : 0;
        await prisma.cashRecord.create({
          data: {
            salespersonId: sp2.id,
            recordDate:    delivDate,
            cashCollected: order.totalValue,
            cashDeposited: order.totalValue - variance,
            bankDeposited: order.totalValue - variance,
            cashHandedOver: 0,
            depositMethod: pick(['BANK','BANK','SPLIT']) as any,
            depositRef:    `TLB-SP2-D${day}-${order.orderNumber}`,
            depositDate:   delivDate,
            variance,
            notes:          variance > 0 ? 'Small variance' : 'Clean deposit',
            reconciledBy:  acc.id,
            reconciledAt:  dateAt(day + 1, 11),
            bankDeposits: {
              create: {
                bankName:   pick(['CBE', 'TeleBirr', 'Awash Bank']),
                amount:     order.totalValue - variance,
                depositRef: `TLB-SP2-D${day}-${order.orderNumber}`,
                depositDate: delivDate,
              },
            },
          },
        });
      }

      await prisma.outletVisit.create({
        data: {
          outletId:     outlet.id,
          userId:       ob2.id,
          visitDate:    orderDate,
          isProductive: !isFailed,
        },
      });
    }
  }

  // ── 14. KPI Targets ───────────────────────────────────────────────────────
  console.log('🎯 KPI Targets...');
  for (const role of [UserRole.SALES_PERSON, UserRole.ORDER_BOOKER]) {
    const exist = await prisma.kpiTarget.findFirst({ where: { userRole: role, userId: null } });
    if (!exist) {
      await prisma.kpiTarget.create({
        data: { userRole: role, visitTarget: 20, productiveTarget: 15, avgOrderTarget: 5000, effectiveFrom: dateAt(1), createdBy: gm.id },
      });
    }
  }

  // ── Summary ───────────────────────────────────────────────────────────────
  const [orders, deliveries, cashRecords, grns, gins, stockReturns, outletVisits] = await Promise.all([
    prisma.order.count(),
    prisma.delivery.count(),
    prisma.cashRecord.count(),
    prisma.goodsReceipt.count(),
    prisma.goodsIssue.count(),
    prisma.stockReturn.count(),
    prisma.outletVisit.count(),
  ]);

  console.log('\n✅ Seed complete!\n');
  console.log(`   Orders:        ${orders}`);
  console.log(`   Deliveries:    ${deliveries}`);
  console.log(`   Cash Records:  ${cashRecords}`);
  console.log(`   GRNs:          ${grns}`);
  console.log(`   GINs:          ${gins}`);
  console.log(`   Stock Returns: ${stockReturns}`);
  console.log(`   Outlet Visits: ${outletVisits}`);
  console.log('\n🔑 Login credentials:');
  console.log('   gm@stika.com     — General Manager   (Password123!)');
  console.log('   sp1@stika.com    — Sales Person 1    (Password123!)');
  console.log('   sp2@stika.com    — Sales Person 2    (Password123!)');
  console.log('   ob1@stika.com    — Order Booker 1    (Password123!)');
  console.log('   ob2@stika.com    — Order Booker 2    (Password123!)');
  console.log('   acc@stika.com    — Accountant        (Password123!)');
  console.log('   store@stika.com  — Storekeeper       (Password123!)');
  console.log('   admin@stika.com  — System Admin      (stika#123456)');
}

main()
  .catch(e => { console.error(e); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
