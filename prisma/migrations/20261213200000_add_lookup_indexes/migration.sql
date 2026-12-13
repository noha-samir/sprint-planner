-- CreateIndex
CREATE INDEX "JiraAccount_accountId_idx" ON "JiraAccount"("accountId");

-- CreateIndex
CREATE INDEX "TaskAssignee_resourceId_idx" ON "TaskAssignee"("resourceId");

-- CreateIndex
CREATE INDEX "JiraAssigneeMap_jiraAccountId_idx" ON "JiraAssigneeMap"("jiraAccountId");

-- CreateIndex
CREATE INDEX "JiraAssigneeMap_resourceId_idx" ON "JiraAssigneeMap"("resourceId");

