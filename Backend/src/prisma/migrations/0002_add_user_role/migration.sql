-- Migration: Add UserRole enum and role column to users table
-- This is a non-destructive additive migration.
-- Existing users get role = 'ADMIN' (the default) automatically.

-- Create the enum type
CREATE TYPE "UserRole" AS ENUM ('ADMIN', 'GUARD');

-- Add the column with a default so existing rows are not broken
ALTER TABLE "users" ADD COLUMN "role" "UserRole" NOT NULL DEFAULT 'ADMIN';
