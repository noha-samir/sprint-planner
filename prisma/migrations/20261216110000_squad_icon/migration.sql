-- Squad icon picked by a super admin (one of a fixed emoji set). Optional; each icon belongs to one squad.
ALTER TABLE "Squad" ADD COLUMN IF NOT EXISTS "icon" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "Squad_icon_key" ON "Squad"("icon");
