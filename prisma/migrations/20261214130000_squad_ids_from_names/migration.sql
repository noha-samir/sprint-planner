-- Squad ids from names (owner decision, Dec 2026).
-- Squads whose id is a number placeholder (squad-1, squad-2, ...) get an id built from their name,
-- with the same rule as src/lib/access/squadId.ts: lower case, runs of anything but a-z / 0-9 become
-- one "-", no "-" at either end, at most 60 characters, "-2", "-3", ... when the id is taken.
-- Squads that already have another id, or whose name gives no id, keep theirs.
-- Every foreign key to "Squad"."id" (and the keys built on it) is ON UPDATE CASCADE, so one UPDATE
-- per squad moves its board, people, Jira settings, history and access rows with it.
-- Sessions carry the squad id, so when anything was renamed everyone is signed out once.

DO $$
DECLARE
  squad RECORD;
  base TEXT;
  candidate TEXT;
  suffix INT;
  renamed INT := 0;
BEGIN
  CREATE TEMP TABLE squad_id_map (old_id TEXT PRIMARY KEY, new_id TEXT NOT NULL UNIQUE) ON COMMIT DROP;

  FOR squad IN SELECT "id", "name" FROM "Squad" WHERE "id" ~ '^squad-[0-9]+$' ORDER BY "id" LOOP
    base := regexp_replace(lower(squad."name"), '[^a-z0-9]+', '-', 'g');
    base := trim(BOTH '-' FROM base);
    base := trim(BOTH '-' FROM left(base, 60));
    IF base = '' THEN
      CONTINUE;
    END IF;
    candidate := base;
    suffix := 1;
    WHILE EXISTS (SELECT 1 FROM "Squad" WHERE "id" = candidate AND "id" <> squad."id")
       OR EXISTS (SELECT 1 FROM squad_id_map WHERE new_id = candidate) LOOP
      suffix := suffix + 1;
      candidate := base || '-' || suffix;
    END LOOP;
    IF candidate <> squad."id" THEN
      INSERT INTO squad_id_map (old_id, new_id) VALUES (squad."id", candidate);
    END IF;
  END LOOP;

  FOR squad IN SELECT old_id, new_id FROM squad_id_map ORDER BY old_id LOOP
    UPDATE "Squad" SET "id" = squad.new_id WHERE "id" = squad.old_id;
    renamed := renamed + 1;
    RAISE NOTICE 'squad % -> %', squad.old_id, squad.new_id;
  END LOOP;

  IF renamed > 0 THEN
    INSERT INTO "SessionVersion" ("email", "version", "updatedAt")
    SELECT DISTINCT lower(trim(emails.email)), 1, now()
    FROM (
      SELECT "email" FROM "User"
      UNION
      SELECT "email" FROM "SquadAccount"
    ) AS emails
    WHERE trim(emails.email) <> ''
    ON CONFLICT ("email") DO UPDATE
      SET "version" = "SessionVersion"."version" + 1,
          "updatedAt" = now();
  END IF;
END $$;
