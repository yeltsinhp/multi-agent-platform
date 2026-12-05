CREATE UNIQUE INDEX "projectAnalysis_one_active_job"
ON "projectAnalysis" ("projectId") WHERE "status" IN ('PENDING', 'RUNNING');
