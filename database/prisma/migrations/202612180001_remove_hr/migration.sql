BEGIN;

DELETE FROM "Session" WHERE "userId" IN (SELECT "id" FROM "User" WHERE "role" = 'HR');

-- Keep linked accounts scoped to their employee profile. Unlinked users need review.
UPDATE "User" AS u
SET "departmentIds" = COALESCE(
      (SELECT e."departmentIds" FROM "Employee" AS e WHERE e."id" = u."employeeId"),
      ARRAY[]::text[]
    ),
    "active" = u."active" AND u."employeeId" IS NOT NULL,
    "role" = 'EMPLOYEE'
WHERE u."role" = 'HR';

ALTER TYPE "Role" RENAME TO "Role_old";
CREATE TYPE "Role" AS ENUM ('ADMIN', 'MANAGER', 'EMPLOYEE');
ALTER TABLE "User" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "User" ALTER COLUMN "role" TYPE "Role" USING "role"::text::"Role";
ALTER TABLE "User" ALTER COLUMN "role" SET DEFAULT 'EMPLOYEE';
DROP TYPE "Role_old";

COMMIT;
