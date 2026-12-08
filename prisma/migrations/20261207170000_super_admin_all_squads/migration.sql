-- Super admins are not members of one squad. They work across every squad.
ALTER TABLE "User" ALTER COLUMN "squadId" DROP NOT NULL;

UPDATE "User" SET "squadId" = NULL WHERE "role" = 'super_admin';
