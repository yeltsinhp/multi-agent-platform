-- CreateEnum
CREATE TYPE "CollaborationTurnState" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'BLOCKED', 'CANCELLED');

-- AlterTable
ALTER TABLE "collaborationExecution" ADD COLUMN     "consentRevokedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "collaborationParticipant" ADD COLUMN     "withdrawnAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "collaborationReview" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "boardId" TEXT NOT NULL,
    "originalId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "round" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "collaborationReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collaborationTurn" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "executionId" TEXT NOT NULL,
    "participantId" TEXT NOT NULL,
    "reviewId" TEXT,
    "conflictId" TEXT,
    "position" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "round" INTEGER NOT NULL,
    "status" "CollaborationTurnState" NOT NULL DEFAULT 'PENDING',
    "inputId" TEXT NOT NULL,
    "dependencyId" TEXT,
    "resultId" TEXT,
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "sessionId" TEXT,
    "leaseToken" TEXT,
    "context" JSONB,
    "contextDigest" TEXT,
    "model" JSONB,
    "errorCode" TEXT,
    "interruption" TEXT,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "collaborationTurn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collaborationDecision" (
    "workspaceId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "boardId" TEXT NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,

    CONSTRAINT "collaborationDecision_pkey" PRIMARY KEY ("boardId","scopeKey")
);

-- CreateTable
CREATE TABLE "collaborationConflict" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "boardId" TEXT NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "leftId" TEXT NOT NULL,
    "rightId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "proposalId" TEXT,
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "collaborationConflict_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "collaborationReview_workspaceId_taskId_id_key" ON "collaborationReview"("workspaceId", "taskId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "collaborationReview_boardId_originalId_key" ON "collaborationReview"("boardId", "originalId");

-- CreateIndex
CREATE INDEX "collaborationTurn_workspaceId_taskId_idx" ON "collaborationTurn"("workspaceId", "taskId");

-- CreateIndex
CREATE UNIQUE INDEX "collaborationTurn_executionId_id_key" ON "collaborationTurn"("executionId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "collaborationTurn_executionId_position_key" ON "collaborationTurn"("executionId", "position");

-- CreateIndex
CREATE INDEX "collaborationConflict_boardId_scopeKey_status_idx" ON "collaborationConflict"("boardId", "scopeKey", "status");

-- CreateIndex
CREATE UNIQUE INDEX "collaborationConflict_workspaceId_taskId_id_key" ON "collaborationConflict"("workspaceId", "taskId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "collaborationConflict_boardId_scopeKey_leftId_rightId_key" ON "collaborationConflict"("boardId", "scopeKey", "leftId", "rightId");

-- AddForeignKey
ALTER TABLE "collaborationEntry" ADD CONSTRAINT "collaborationEntry_workspaceId_taskId_participantId_fkey" FOREIGN KEY ("workspaceId", "taskId", "participantId") REFERENCES "collaborationParticipant"("workspaceId", "taskId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationReview" ADD CONSTRAINT "collaborationReview_workspaceId_taskId_boardId_fkey" FOREIGN KEY ("workspaceId", "taskId", "boardId") REFERENCES "collaborationBoard"("workspaceId", "taskId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationReview" ADD CONSTRAINT "collaborationReview_workspaceId_taskId_originalId_fkey" FOREIGN KEY ("workspaceId", "taskId", "originalId") REFERENCES "collaborationEntry"("workspaceId", "taskId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationTurn" ADD CONSTRAINT "collaborationTurn_workspaceId_taskId_executionId_fkey" FOREIGN KEY ("workspaceId", "taskId", "executionId") REFERENCES "collaborationExecution"("workspaceId", "taskId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationTurn" ADD CONSTRAINT "collaborationTurn_workspaceId_taskId_participantId_fkey" FOREIGN KEY ("workspaceId", "taskId", "participantId") REFERENCES "collaborationParticipant"("workspaceId", "taskId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationTurn" ADD CONSTRAINT "collaborationTurn_workspaceId_taskId_reviewId_fkey" FOREIGN KEY ("workspaceId", "taskId", "reviewId") REFERENCES "collaborationReview"("workspaceId", "taskId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationTurn" ADD CONSTRAINT "collaborationTurn_workspaceId_taskId_conflictId_fkey" FOREIGN KEY ("workspaceId", "taskId", "conflictId") REFERENCES "collaborationConflict"("workspaceId", "taskId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationTurn" ADD CONSTRAINT "collaborationTurn_workspaceId_taskId_inputId_fkey" FOREIGN KEY ("workspaceId", "taskId", "inputId") REFERENCES "collaborationEntry"("workspaceId", "taskId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationTurn" ADD CONSTRAINT "collaborationTurn_workspaceId_taskId_resultId_fkey" FOREIGN KEY ("workspaceId", "taskId", "resultId") REFERENCES "collaborationEntry"("workspaceId", "taskId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationTurn" ADD CONSTRAINT "collaborationTurn_executionId_dependencyId_fkey" FOREIGN KEY ("executionId", "dependencyId") REFERENCES "collaborationTurn"("executionId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationDecision" ADD CONSTRAINT "collaborationDecision_workspaceId_taskId_boardId_fkey" FOREIGN KEY ("workspaceId", "taskId", "boardId") REFERENCES "collaborationBoard"("workspaceId", "taskId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationDecision" ADD CONSTRAINT "collaborationDecision_workspaceId_taskId_entryId_fkey" FOREIGN KEY ("workspaceId", "taskId", "entryId") REFERENCES "collaborationEntry"("workspaceId", "taskId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationConflict" ADD CONSTRAINT "collaborationConflict_workspaceId_taskId_boardId_fkey" FOREIGN KEY ("workspaceId", "taskId", "boardId") REFERENCES "collaborationBoard"("workspaceId", "taskId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationConflict" ADD CONSTRAINT "collaborationConflict_workspaceId_taskId_leftId_fkey" FOREIGN KEY ("workspaceId", "taskId", "leftId") REFERENCES "collaborationEntry"("workspaceId", "taskId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationConflict" ADD CONSTRAINT "collaborationConflict_workspaceId_taskId_rightId_fkey" FOREIGN KEY ("workspaceId", "taskId", "rightId") REFERENCES "collaborationEntry"("workspaceId", "taskId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationConflict" ADD CONSTRAINT "collaborationConflict_workspaceId_taskId_proposalId_fkey" FOREIGN KEY ("workspaceId", "taskId", "proposalId") REFERENCES "collaborationEntry"("workspaceId", "taskId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
