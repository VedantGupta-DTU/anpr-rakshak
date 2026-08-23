/**
 * seed-guard.js
 * ─────────────
 * One-time script to provision the guard user in the database.
 *
 * Usage:
 *   cd Backend
 *   node scripts/seed-guard.js
 *
 * Environment variables are loaded from .env automatically via dotenv.
 *
 * The guard user is created with:
 *   - role: GUARD
 *   - isVerified: true  (pre-verified, no OTP needed)
 *   - A bcrypt-hashed password you supply here or via env var
 *
 * Run this once per environment. Running it again will update the password
 * if the email already exists but is not yet verified. If the user is already
 * verified, it will print a message and exit cleanly.
 */

import "dotenv/config";
import bcrypt from "bcrypt";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

// ── Config ────────────────────────────────────────────────────────────────────
const GUARD_EMAIL    = process.env.GUARD_EMAIL    ?? "guard@dtu.ac.in";
const GUARD_PASSWORD = process.env.GUARD_PASSWORD ?? "Guard@DTU2025!";
const SALT_ROUNDS    = 10;

// ─────────────────────────────────────────────────────────────────────────────

async function main() {
    console.log("🔧  Seeding guard user...");
    console.log(`   Email    : ${GUARD_EMAIL}`);
    console.log(`   Role     : GUARD`);
    console.log(`   Verified : true\n`);

    const existing = await prisma.user.findUnique({ where: { email: GUARD_EMAIL } });

    if (existing?.isVerified) {
        console.log("✅  Guard user already exists and is verified. No changes made.");
        console.log(`   ID: ${existing.id}`);
        return;
    }

    const hashedPassword = await bcrypt.hash(GUARD_PASSWORD, SALT_ROUNDS);

    const user = await prisma.user.upsert({
        where:  { email: GUARD_EMAIL },
        update: { password: hashedPassword, role: "GUARD", isVerified: true },
        create: {
            email:       GUARD_EMAIL,
            password:    hashedPassword,
            role:        "GUARD",
            isVerified:  true,
        },
    });

    console.log("✅  Guard user seeded successfully!");
    console.log(`   ID    : ${user.id}`);
    console.log(`   Email : ${user.email}`);
    console.log(`   Role  : ${user.role}\n`);
    console.log("⚠️  IMPORTANT: Change the default password in production!");
    console.log(`   Set GUARD_EMAIL and GUARD_PASSWORD in your .env before running this script.\n`);
}

main()
    .catch((err) => {
        console.error("❌  Seed failed:", err.message);
        process.exit(1);
    })
    .finally(() => prisma.$disconnect());
