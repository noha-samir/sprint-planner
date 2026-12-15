ALTER TABLE "SquadJiraConfig" ADD COLUMN "excludedDeliveryIssueTypes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- One-time copy of the issue types Delivery used to skip in code.
UPDATE "SquadJiraConfig"
SET "excludedDeliveryIssueTypes" = ARRAY[
  'IR',
  'Infra Request',
  'Sample Test',
  'Sample Test Set',
  'Test Automation',
  'Test Automation Task',
  'Design',
  'Design Task'
]::TEXT[]
WHERE cardinality("excludedDeliveryIssueTypes") = 0;
