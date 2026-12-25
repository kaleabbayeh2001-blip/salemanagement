import { PrismaClient, UserRole } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

// ─── Hardcoded System Admin ───────────────────────────────────────────────────
// This account is always created / restored regardless of existing data.
// Credentials here must stay in sync with src/utils/bootstrapAdmin.ts.
const ADMIN_EMAIL    = 'admin@stika.com';
const ADMIN_PASSWORD = 'stika#123456';

async function main() {
  // ── 1. Always ensure the System Admin exists with the correct credentials ──
  const adminHash = await bcrypt.hash(ADMIN_PASSWORD, 12);
  await prisma.user.upsert({
    where:  { email: ADMIN_EMAIL },
    update: { passwordHash: adminHash, role: UserRole.SYSTEM_ADMIN, isActive: true },
    create: {
      employeeCode: 'ADMIN-001',
      name:         'System Admin',
      email:        ADMIN_EMAIL,
      passwordHash: adminHash,
      role:         UserRole.SYSTEM_ADMIN,
      isActive:     true,
    },
  });
  console.log('✅ System Admin ensured — admin@stika.com / stika#123456');

  // ── 2. Seed demo users only on a fresh database (no other users yet) ──────
  const otherCount = await prisma.user.count({
    where: { email: { not: ADMIN_EMAIL } },
  });

  if (otherCount > 0) {
    console.log(`⏭️  Demo seed skipped — ${otherCount} other user(s) already exist.`);
    return;
  }

  console.log('🌱 Fresh database detected — creating demo users...');

  const pw = await bcrypt.hash('Password123!', 12);

  const demoUsers: { employeeCode: string; name: string; email: string; role: UserRole }[] = [
    { employeeCode: 'EMP-001', name: 'Abebe Girma',    email: 'gm@stika.com',    role: UserRole.GENERAL_MANAGER },
    { employeeCode: 'EMP-002', name: 'Kebede Tadesse', email: 'sp1@stika.com',   role: UserRole.SALES_PERSON    },
    { employeeCode: 'EMP-003', name: 'Tigist Bekele',  email: 'ob1@stika.com',   role: UserRole.ORDER_BOOKER    },
    { employeeCode: 'EMP-004', name: 'Meron Hailu',    email: 'acc@stika.com',   role: UserRole.ACCOUNTANT      },
    { employeeCode: 'EMP-005', name: 'Dawit Alemu',    email: 'store@stika.com', role: UserRole.STOREKEEPER     },
  ];

  for (const u of demoUsers) {
    await prisma.user.upsert({
      where:  { email: u.email },
      update: {},
      create: { ...u, passwordHash: pw },
    });
  }

  console.log('');
  console.log('📧 Demo Credentials (Password: Password123!)');
  console.log('   gm@stika.com       — General Manager');
  console.log('   sp1@stika.com      — Sales Person');
  console.log('   ob1@stika.com      — Order Booker');
  console.log('   acc@stika.com      — Accountant');
  console.log('   store@stika.com    — Storekeeper');
}

main()
  .catch(e => { console.error(e); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
