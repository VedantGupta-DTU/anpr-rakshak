/**
 * seed-admin.js
 * ─────────────
 * One-time script to provision an admin user in the database.
 *
 * Usage:
 *   cd Backend
 *   node scripts/seed-admin.js
 *
 * Environment variables are loaded from .env automatically via dotenv.
 *
 * The admin user is created with:
 *   - role: ADMIN
 *   - isVerified: true  (pre-verified, no OTP needed — so this works even
 *     without SMTP configured, unlike signing up through the app)
 *   - A bcrypt-hashed credential you supply via env var
 *
 * Run this once per environment. Running it again will update the stored
 * credential if the email already exists but is not yet verified. If the user
 * is already verified, it will print a message and exit cleanly.
 */

import "dotenv/config";
import bcrypt from "bcrypt";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

// ── Config ────────────────────────────────────────────────────────────────────
// Set both in .env before running. The script refuses to invent a default —
// a known-value admin login is exactly the kind of thing that survives into
// production by accident.
const ADMIN_EMAIL    = process.env.ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const SALT_ROUNDS    = 10;

// ─────────────────────────────────────────────────────────────────────────────

async function main() {
    if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
        console.error("❌  ADMIN_EMAIL and ADMIN_PASSWORD must be set in Backend/.env\n");
        console.error("   Example:");
        console.error("     ADMIN_EMAIL=you@dtu.ac.in");
        console.error("     ADMIN_PASSWORD=<choose a strong one>\n");
        process.exit(1);
    }

    console.log("🔧  Seeding admin user...");
    console.log(`   Email    : ${ADMIN_EMAIL}`);
    console.log(`   Role     : ADMIN`);
    console.log(`   Verified : true\n`);

    const existing = await prisma.user.findUnique({ where: { email: ADMIN_EMAIL } });

    if (existing?.isVerified) {
        console.log("✅  Admin user already exists and is verified. No changes made.");
        console.log(`   ID: ${existing.id}`);
        return;
    }

    const hashed = await bcrypt.hash(ADMIN_PASSWORD, SALT_ROUNDS);

    const user = await prisma.user.upsert({
        where:  { email: ADMIN_EMAIL },
        update: { password: hashed, role: "ADMIN", isVerified: true },
        create: {
            email:      ADMIN_EMAIL,
            password:   hashed,
            role:       "ADMIN",
            isVerified: true,
        },
    });

    console.log("✅  Admin user seeded successfully!");
    console.log(`   ID    : ${user.id}`);
    console.log(`   Email : ${user.email}`);
    console.log(`   Role  : ${user.role}\n`);
    console.log("   Sign in at /login with the email and password you set in .env.\n");
}

main()
    .catch((err) => {
        console.error("❌  Seed failed:", err.message);
        process.exit(1);
    })
    .finally(() => prisma.$disconnect());
