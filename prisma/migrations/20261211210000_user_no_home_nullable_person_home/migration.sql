-- Access borrow-only flag.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "noHome" BOOLEAN NOT NULL DEFAULT false;

-- PersonHome with null squadId = float / no home (still borrowable).
ALTER TABLE "PersonHome" DROP CONSTRAINT IF EXISTS "PersonHome_squadId_fkey";
ALTER TABLE "PersonHome" ALTER COLUMN "squadId" DROP NOT NULL;
ALTER TABLE "PersonHome" ADD CONSTRAINT "PersonHome_squadId_fkey" FOREIGN KEY ("squadId") REFERENCES "Squad"("id") ON DELETE SET NULL ON UPDATE CASCADE;
