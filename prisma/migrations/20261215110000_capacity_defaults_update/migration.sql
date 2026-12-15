-- Owner's corrections to the default reserved activities: Refinement is for Backend only, and the
-- squad retrospective goes on the last working day. Changes only those two activities, and only while
-- they still hold the first default values (a list a super admin already edited is left alone).
UPDATE "CapacitySettings"
SET "reservedActivities" = (
      SELECT jsonb_agg(
        CASE
          WHEN a->>'id' = 'refinement' AND a->>'appliesTo' = 'all' THEN jsonb_set(a, '{appliesTo}', '"be"')
          WHEN a->>'id' = 'squad-retrospectives' AND a->>'when' = 'spread' THEN jsonb_set(a, '{when}', '"lastDay"')
          ELSE a
        END
        ORDER BY ord
      )
      FROM jsonb_array_elements("reservedActivities") WITH ORDINALITY AS t(a, ord)
    ),
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "id" = 1
  AND jsonb_typeof("reservedActivities") = 'array'
  AND jsonb_array_length("reservedActivities") > 0
  AND EXISTS (
    SELECT 1 FROM jsonb_array_elements("reservedActivities") a
    WHERE (a->>'id' = 'refinement' AND a->>'appliesTo' = 'all')
       OR (a->>'id' = 'squad-retrospectives' AND a->>'when' = 'spread')
  );
