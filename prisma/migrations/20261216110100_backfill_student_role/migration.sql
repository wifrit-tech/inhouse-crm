-- Correct existing student login accounts in place (no deletions).
UPDATE "User" AS u
SET role = 'STUDENT',
    "customRoleId" = NULL,
    "updatedAt" = now()
WHERE EXISTS (
  SELECT 1 FROM "Student" AS s WHERE s."userId" = u."id"
)
AND u.role <> 'STUDENT';
