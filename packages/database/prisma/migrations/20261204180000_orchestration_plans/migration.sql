-- AlterTable
ALTER TABLE "collaborationExecution" ADD COLUMN     "orchestrationPlanId" TEXT,
ADD COLUMN     "orchestrationUnitId" TEXT;

-- CreateTable
CREATE TABLE "orchestrationPlan" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "boardId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "document" JSONB NOT NULL,
    "digest" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "orchestrationPlan_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "orchestrationPlan_workspaceId_taskId_id_key" ON "orchestrationPlan"("workspaceId", "taskId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "orchestrationPlan_taskId_version_key" ON "orchestrationPlan"("taskId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "collaborationExecution_orchestrationPlanId_orchestrationUni_key" ON "collaborationExecution"("orchestrationPlanId", "orchestrationUnitId");

-- AddForeignKey
ALTER TABLE "collaborationExecution" ADD CONSTRAINT "collaborationExecution_workspaceId_taskId_orchestrationPla_fkey" FOREIGN KEY ("workspaceId", "taskId", "orchestrationPlanId") REFERENCES "orchestrationPlan"("workspaceId", "taskId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orchestrationPlan" ADD CONSTRAINT "orchestrationPlan_workspaceId_taskId_boardId_fkey" FOREIGN KEY ("workspaceId", "taskId", "boardId") REFERENCES "collaborationBoard"("workspaceId", "taskId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- El padre no toma plazas; cada unidad usa un trabajo existente de colaboración.
DROP INDEX collaboration_active_board_idx;
CREATE UNIQUE INDEX collaboration_active_board_idx ON "collaborationExecution" ("boardId")
WHERE "orchestrationPlanId" IS NULL AND ("status" IN ('PENDING', 'RUNNING') OR "activeSessionId" IS NOT NULL);

ALTER TABLE "collaborationExecution" ADD CONSTRAINT orchestration_unit_pair
CHECK (("orchestrationPlanId" IS NULL) = ("orchestrationUnitId" IS NULL));

CREATE FUNCTION preserve_orchestration_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."document" IS DISTINCT FROM OLD."document" OR NEW."digest" IS DISTINCT FROM OLD."digest"
    OR NEW."version" IS DISTINCT FROM OLD."version" OR NEW."boardId" IS DISTINCT FROM OLD."boardId"
    OR NEW."workspaceId" IS DISTINCT FROM OLD."workspaceId" OR NEW."taskId" IS DISTINCT FROM OLD."taskId"
    OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
    OR (OLD."approvedAt" IS NOT NULL AND (NEW."approvedAt" IS DISTINCT FROM OLD."approvedAt"
      OR NEW."approvedById" IS DISTINCT FROM OLD."approvedById" OR NEW."status" IS DISTINCT FROM OLD."status")) THEN
    RAISE EXCEPTION 'La versión del plan es inmutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER orchestration_version_immutable BEFORE UPDATE ON "orchestrationPlan"
FOR EACH ROW EXECUTE FUNCTION preserve_orchestration_version();
