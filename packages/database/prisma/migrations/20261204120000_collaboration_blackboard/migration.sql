-- CreateEnum
CREATE TYPE "CollaborationPattern" AS ENUM ('SEQUENTIAL', 'HIERARCHICAL', 'PARALLEL', 'NETWORK');

-- CreateEnum
CREATE TYPE "CollaborationState" AS ENUM ('DRAFT', 'READY', 'IN_REVIEW', 'BLOCKED', 'COMPLETED', 'CANCELLED', 'ARCHIVED');

-- CreateTable
CREATE TABLE "collaborationTask" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "ecosystemId" TEXT,
    "createdById" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "objective" TEXT NOT NULL,
    "criteria" TEXT[],
    "constraints" TEXT[],
    "pattern" "CollaborationPattern" NOT NULL,
    "status" "CollaborationState" NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "collaborationTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collaborationProject" (
    "workspaceId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,

    CONSTRAINT "collaborationProject_pkey" PRIMARY KEY ("workspaceId","taskId","projectId")
);

-- CreateTable
CREATE TABLE "collaborationBoard" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "collaborationBoard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collaborationParticipant" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "assignmentId" TEXT NOT NULL,
    "manifestId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "collaborationParticipant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collaborationEntry" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "boardId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "schemaVersion" INTEGER NOT NULL DEFAULT 1,
    "authorId" TEXT NOT NULL,
    "authorType" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "visibility" TEXT NOT NULL,
    "correlationId" TEXT NOT NULL,
    "requestKey" TEXT NOT NULL,
    "requestDigest" TEXT NOT NULL,
    "replyToId" TEXT,
    "executionId" TEXT,
    "participantId" TEXT,
    "sessionId" TEXT,
    "payload" JSONB NOT NULL,
    "evidence" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "collaborationEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collaborationRecipient" (
    "workspaceId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "participantId" TEXT NOT NULL,

    CONSTRAINT "collaborationRecipient_pkey" PRIMARY KEY ("entryId","participantId")
);

-- CreateTable
CREATE TABLE "collaborationExecution" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "boardId" TEXT NOT NULL,
    "machineId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "status" "ProjectAnalysisStatus" NOT NULL DEFAULT 'PENDING',
    "snapshot" JSONB NOT NULL,
    "snapshotDigest" TEXT NOT NULL,
    "checkpoint" JSONB NOT NULL DEFAULT '[]',
    "consentAt" TIMESTAMP(3) NOT NULL,
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "modelRequestCount" INTEGER NOT NULL DEFAULT 0,
    "workerId" TEXT,
    "leaseToken" TEXT,
    "leaseExpiresAt" TIMESTAMP(3),
    "activeSessionId" TEXT,
    "cancelRequestedAt" TIMESTAMP(3),
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "collaborationExecution_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "collaborationTask_workspaceId_status_idx" ON "collaborationTask"("workspaceId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "collaborationTask_workspaceId_id_key" ON "collaborationTask"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "collaborationBoard_taskId_key" ON "collaborationBoard"("taskId");

-- CreateIndex
CREATE UNIQUE INDEX "collaborationBoard_workspaceId_taskId_id_key" ON "collaborationBoard"("workspaceId", "taskId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "collaborationBoard_workspaceId_taskId_key" ON "collaborationBoard"("workspaceId", "taskId");

-- CreateIndex
CREATE UNIQUE INDEX "collaborationParticipant_workspaceId_taskId_id_key" ON "collaborationParticipant"("workspaceId", "taskId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "collaborationParticipant_taskId_assignmentId_key" ON "collaborationParticipant"("taskId", "assignmentId");

-- CreateIndex
CREATE UNIQUE INDEX "collaborationEntry_workspaceId_taskId_id_key" ON "collaborationEntry"("workspaceId", "taskId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "collaborationEntry_boardId_sequence_key" ON "collaborationEntry"("boardId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "collaborationEntry_boardId_authorId_requestKey_key" ON "collaborationEntry"("boardId", "authorId", "requestKey");

-- CreateIndex
CREATE INDEX "collaborationExecution_status_leaseExpiresAt_createdAt_idx" ON "collaborationExecution"("status", "leaseExpiresAt", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "collaborationExecution_workspaceId_taskId_id_key" ON "collaborationExecution"("workspaceId", "taskId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "teamManifest_workspaceId_projectId_id_key" ON "teamManifest"("workspaceId", "projectId", "id");

-- AddForeignKey
ALTER TABLE "collaborationTask" ADD CONSTRAINT "collaborationTask_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationTask" ADD CONSTRAINT "collaborationTask_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationTask" ADD CONSTRAINT "collaborationTask_workspaceId_ecosystemId_fkey" FOREIGN KEY ("workspaceId", "ecosystemId") REFERENCES "ecosystem"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationProject" ADD CONSTRAINT "collaborationProject_workspaceId_taskId_fkey" FOREIGN KEY ("workspaceId", "taskId") REFERENCES "collaborationTask"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationProject" ADD CONSTRAINT "collaborationProject_workspaceId_projectId_fkey" FOREIGN KEY ("workspaceId", "projectId") REFERENCES "project"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationBoard" ADD CONSTRAINT "collaborationBoard_workspaceId_taskId_fkey" FOREIGN KEY ("workspaceId", "taskId") REFERENCES "collaborationTask"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationParticipant" ADD CONSTRAINT "collaborationParticipant_workspaceId_taskId_projectId_fkey" FOREIGN KEY ("workspaceId", "taskId", "projectId") REFERENCES "collaborationProject"("workspaceId", "taskId", "projectId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationParticipant" ADD CONSTRAINT "collaborationParticipant_workspaceId_projectId_assignmentI_fkey" FOREIGN KEY ("workspaceId", "projectId", "assignmentId") REFERENCES "specialistAssignment"("workspaceId", "projectId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationParticipant" ADD CONSTRAINT "collaborationParticipant_workspaceId_projectId_manifestId_fkey" FOREIGN KEY ("workspaceId", "projectId", "manifestId") REFERENCES "teamManifest"("workspaceId", "projectId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationEntry" ADD CONSTRAINT "collaborationEntry_workspaceId_taskId_boardId_fkey" FOREIGN KEY ("workspaceId", "taskId", "boardId") REFERENCES "collaborationBoard"("workspaceId", "taskId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationEntry" ADD CONSTRAINT "collaborationEntry_workspaceId_taskId_replyToId_fkey" FOREIGN KEY ("workspaceId", "taskId", "replyToId") REFERENCES "collaborationEntry"("workspaceId", "taskId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationEntry" ADD CONSTRAINT "collaborationEntry_workspaceId_taskId_executionId_fkey" FOREIGN KEY ("workspaceId", "taskId", "executionId") REFERENCES "collaborationExecution"("workspaceId", "taskId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationRecipient" ADD CONSTRAINT "collaborationRecipient_workspaceId_taskId_entryId_fkey" FOREIGN KEY ("workspaceId", "taskId", "entryId") REFERENCES "collaborationEntry"("workspaceId", "taskId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationRecipient" ADD CONSTRAINT "collaborationRecipient_workspaceId_taskId_participantId_fkey" FOREIGN KEY ("workspaceId", "taskId", "participantId") REFERENCES "collaborationParticipant"("workspaceId", "taskId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationExecution" ADD CONSTRAINT "collaborationExecution_workspaceId_taskId_boardId_fkey" FOREIGN KEY ("workspaceId", "taskId", "boardId") REFERENCES "collaborationBoard"("workspaceId", "taskId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationExecution" ADD CONSTRAINT "collaborationExecution_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "localMachine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION reject_collaboration_entry_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Las publicaciones del Blackboard son inmutables';
END;
$$;

CREATE TRIGGER collaboration_entry_immutable BEFORE UPDATE ON "collaborationEntry"
FOR EACH ROW EXECUTE FUNCTION reject_collaboration_entry_update();

CREATE UNIQUE INDEX collaboration_active_board_idx ON "collaborationExecution" ("boardId")
WHERE "status" IN ('PENDING', 'RUNNING') OR "activeSessionId" IS NOT NULL;
