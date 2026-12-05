-- AlterTable
ALTER TABLE "collaborationConflict" ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "revisions" JSONB NOT NULL DEFAULT '[]';

-- CreateTable
CREATE TABLE "collaborationEvidenceShare" (
    "workspaceId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "sourceProjectId" TEXT NOT NULL,
    "participantId" TEXT NOT NULL,
    "evidenceId" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "authorizedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "collaborationEvidenceShare_pkey" PRIMARY KEY ("taskId","participantId","evidenceId")
);

-- CreateIndex
CREATE INDEX "collaborationEvidenceShare_workspaceId_taskId_idx" ON "collaborationEvidenceShare"("workspaceId", "taskId");

-- AddForeignKey
ALTER TABLE "collaborationEvidenceShare" ADD CONSTRAINT "collaborationEvidenceShare_workspaceId_taskId_sourceProjec_fkey" FOREIGN KEY ("workspaceId", "taskId", "sourceProjectId") REFERENCES "collaborationProject"("workspaceId", "taskId", "projectId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationEvidenceShare" ADD CONSTRAINT "collaborationEvidenceShare_workspaceId_taskId_participantI_fkey" FOREIGN KEY ("workspaceId", "taskId", "participantId") REFERENCES "collaborationParticipant"("workspaceId", "taskId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collaborationEvidenceShare" ADD CONSTRAINT "collaborationEvidenceShare_evidenceId_fkey" FOREIGN KEY ("evidenceId") REFERENCES "projectAnalysisEvidence"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
