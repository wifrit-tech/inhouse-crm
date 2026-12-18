-- Student login accounts are not staff and must never carry a staff role.
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'STUDENT';
