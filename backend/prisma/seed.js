'use strict';
// Plain JS seed — runs at startup on Render (no ts-node needed)
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Seeding users...');

  const pw = await bcrypt.hash('Password123!', 12);

  const users = [
    { employeeCode: 'EMP-001', name: 'Abebe Girma',    email: 'gm@stika.com',    role: 'GENERAL_MANAGER' },
    { employeeCode: 'EMP-002', name: 'Kebede Tadesse', email: 'sp1@stika.com',   role: 'SALES_PERSON'    },
    { employeeCode: 'EMP-003', name: 'Tigist Bekele',  email: 'ob1@stika.com',   role: 'ORDER_BOOKER'    },
    { employeeCode: 'EMP-004', name: 'Meron Hailu',    email: 'acc@stika.com',   role: 'ACCOUNTANT'      },
    { employeeCode: 'EMP-005', name: 'Dawit Alemu',    email: 'store@stika.com', role: 'STOREKEEPER'     },
    { employeeCode: 'EMP-006', name: 'Admin User',     email: 'admin@stika.com', role: 'SYSTEM_ADMIN'    },
  ];

  for (const u of users) {
    await prisma.user.upsert({
      where:  { email: u.email },
      update: { passwordHash: pw },
      create: { ...u, passwordHash: pw },
    });
  }

  console.log('✅ Users seeded successfully!');
  console.log('   admin@stika.com  / Password123!');
  console.log('   gm@stika.com     / Password123!');
  console.log('   sp1@stika.com    / Password123!');
}

main()
  .catch((e) => { console.error('❌ Seed failed:', e); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
