-- AddForeignKey
ALTER TABLE "TaskEstimatedBaseline" ADD CONSTRAINT "TaskEstimatedBaseline_squadId_taskId_fkey" FOREIGN KEY ("squadId", "taskId") REFERENCES "Task"("squadId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskNeedRemark" ADD CONSTRAINT "TaskNeedRemark_squadId_taskId_fkey" FOREIGN KEY ("squadId", "taskId") REFERENCES "Task"("squadId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DashboardTaskOrder" ADD CONSTRAINT "DashboardTaskOrder_squadId_taskId_fkey" FOREIGN KEY ("squadId", "taskId") REFERENCES "Task"("squadId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

