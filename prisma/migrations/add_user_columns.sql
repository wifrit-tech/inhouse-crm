-- Migration: add_user_columns
-- Adds passwordSetAt and mustChangePassword to User table
-- Adds registrationId to Student table

-- Add passwordSetAt column to User table
ALTER TABLE "User" ADD COLUMN "passwordSetAt" TIMESTAMP;

-- Add mustChangePassword column to User table
ALTER TABLE "User" ADD COLUMN "mustChangePassword" BOOLEAN NOT NULL DEFAULT true;

-- Add registrationId column to Student table
ALTER TABLE "Student" ADD COLUMN "registrationId" VARCHAR(191);

-- Create unique constraint on Student.registrationId per organization
CREATE UNIQUE INDEX "Student_organizationId_registrationId_key" ON "Student"("organizationId", "registrationId");