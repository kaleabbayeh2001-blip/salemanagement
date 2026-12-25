/**
 * bootstrapAdmin
 * ──────────────
 * Ensures the System Admin account exists on first startup.
 * Called once at server startup — safe to run on every deploy.
 *
 * Behaviour:
 *  • If no account with ADMIN_EMAIL exists, it is created with the default
 *    credentials defined below.
 *  • If the account already exists, nothing is changed.  Any password or
 *    profile updates made through the application are preserved across
 *    restarts.
 */

import bcrypt from 'bcryptjs';
import { prisma } from '../config/database';
import { logger } from './logger';

const ADMIN_EMAIL         = 'admin@stika.com';
const ADMIN_PASSWORD      = 'stika#123456';
const ADMIN_EMPLOYEE_CODE = 'ADMIN-001';
const ADMIN_NAME          = 'System Admin';

// Normalised once here so every lookup and insert uses the same casing,
// consistent with how auth.controller.ts and users.controller.ts handle emails.
const ADMIN_EMAIL_NORMALISED = ADMIN_EMAIL.toLowerCase();

export async function bootstrapAdmin(): Promise<void> {
  try {
    // Check whether the admin account already exists.
    const existing = await prisma.user.findUnique({
      where: { email: ADMIN_EMAIL_NORMALISED },
    });

    if (existing) {
      // Account is present — leave it completely untouched so that any
      // password change made through the application survives a restart.
      logger.info(`ℹ️  System Admin already exists — no changes made (${ADMIN_EMAIL_NORMALISED})`);
      return;
    }

    // First-time setup: create the account with a hashed default password.
    const passwordHash = await bcrypt.hash(ADMIN_PASSWORD, 12);

    await prisma.user.create({
      data: {
        employeeCode: ADMIN_EMPLOYEE_CODE,
        name:         ADMIN_NAME,
        email:        ADMIN_EMAIL_NORMALISED,
        passwordHash,
        role:         'SYSTEM_ADMIN',
        isActive:     true,
      },
    });

    logger.info(`✅ System Admin created — ${ADMIN_EMAIL_NORMALISED}`);
  } catch (err) {
    // Log but don't crash the server — the rest of the app can still run.
    logger.error('❌ Failed to bootstrap System Admin:', err);
  }
}
