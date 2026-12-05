-- CreateEnum
CREATE TYPE "EcosystemNodeKind" AS ENUM ('PROJECT', 'EXTERNAL');

-- CreateEnum
CREATE TYPE "DependencySource" AS ENUM ('DECLARED', 'DETECTED');

-- CreateEnum
CREATE TYPE "DependencyReview" AS ENUM ('PENDING', 'CONFIRMED', 'REJECTED');

-- CreateEnum
CREATE TYPE "EcosystemAnalysisKind" AS ENUM ('GRAPH', 'IMPACT');

-- CreateTable
CREATE TABLE "ecosystem" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "purpose" TEXT,
    "status" "WorkspaceStatus" NOT NULL DEFAULT 'ACTIVE',
    "graphVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "ecosystem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "externalSystem" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "category" TEXT NOT NULL,
    "sanitizedEndpoint" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "externalSystem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ecosystemNode" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "ecosystemId" TEXT NOT NULL,
    "kind" "EcosystemNodeKind" NOT NULL,
    "projectId" TEXT,
    "externalId" TEXT,
    "removedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ecosystemNode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ecosystemDependency" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "ecosystemId" TEXT NOT NULL,
    "consumerId" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "scope" TEXT,
    "description" TEXT NOT NULL,
    "source" "DependencySource" NOT NULL,
    "review" "DependencyReview" NOT NULL DEFAULT 'PENDING',
    "outdatedAt" TIMESTAMP(3),
    "confidence" TEXT,
    "evidence" JSONB NOT NULL,
    "contract" JSONB,
    "analysisId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ecosystemDependency_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ecosystemDependencyRevision" (
    "id" TEXT NOT NULL,
    "dependencyId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "graphVersion" INTEGER NOT NULL,
    "action" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ecosystemDependencyRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ecosystemAnalysis" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "ecosystemId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "machineId" TEXT,
    "kind" "EcosystemAnalysisKind" NOT NULL,
    "mode" "ProjectAnalysisMode" NOT NULL,
    "status" "ProjectAnalysisStatus" NOT NULL DEFAULT 'PENDING',
    "consentAt" TIMESTAMP(3),
    "graphVersion" INTEGER NOT NULL,
    "inputHash" TEXT NOT NULL,
    "request" JSONB NOT NULL,
    "snapshot" JSONB NOT NULL,
    "result" JSONB,
    "checkpoint" JSONB,
    "events" JSONB NOT NULL DEFAULT '[]',
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "modelRequestCount" INTEGER NOT NULL DEFAULT 0,
    "activeSessionId" TEXT,
    "leaseToken" TEXT,
    "leaseExpiresAt" TIMESTAMP(3),
    "workerId" TEXT,
    "cancelRequestedAt" TIMESTAMP(3),
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "ecosystemAnalysis_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "ecosystemNode" ADD CONSTRAINT "ecosystemNode_kind_check"
CHECK (("kind" = 'PROJECT' AND "projectId" IS NOT NULL AND "externalId" IS NULL)
    OR ("kind" = 'EXTERNAL' AND "externalId" IS NOT NULL AND "projectId" IS NULL));

ALTER TABLE "ecosystemAnalysis" ADD CONSTRAINT "ecosystemAnalysis_consent_check"
CHECK ("mode" <> 'INTELLIGENT' OR ("consentAt" IS NOT NULL AND "machineId" IS NOT NULL));

CREATE UNIQUE INDEX "ecosystemAnalysis_active_input_key"
ON "ecosystemAnalysis" ("ecosystemId", "inputHash")
WHERE "status" IN ('PENDING', 'RUNNING') OR "activeSessionId" IS NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "ecosystem_workspaceId_slug_key" ON "ecosystem"("workspaceId", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "ecosystem_workspaceId_id_key" ON "ecosystem"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "externalSystem_workspaceId_id_key" ON "externalSystem"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ecosystemNode_workspaceId_ecosystemId_id_key" ON "ecosystemNode"("workspaceId", "ecosystemId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ecosystemNode_ecosystemId_projectId_key" ON "ecosystemNode"("ecosystemId", "projectId");

-- CreateIndex
CREATE UNIQUE INDEX "ecosystemNode_ecosystemId_externalId_key" ON "ecosystemNode"("ecosystemId", "externalId");

-- CreateIndex
CREATE INDEX "ecosystemDependency_workspaceId_ecosystemId_idx" ON "ecosystemDependency"("workspaceId", "ecosystemId");

-- CreateIndex
CREATE UNIQUE INDEX "ecosystemDependency_ecosystemId_consumerId_providerId_type_key" ON "ecosystemDependency"("ecosystemId", "consumerId", "providerId", "type");

-- CreateIndex
CREATE UNIQUE INDEX "ecosystemDependencyRevision_dependencyId_graphVersion_key" ON "ecosystemDependencyRevision"("dependencyId", "graphVersion");

-- CreateIndex
CREATE INDEX "ecosystemAnalysis_workspaceId_ecosystemId_createdAt_idx" ON "ecosystemAnalysis"("workspaceId", "ecosystemId", "createdAt");

-- CreateIndex
CREATE INDEX "ecosystemAnalysis_status_leaseExpiresAt_createdAt_idx" ON "ecosystemAnalysis"("status", "leaseExpiresAt", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ecosystemAnalysis_workspaceId_ecosystemId_id_key" ON "ecosystemAnalysis"("workspaceId", "ecosystemId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "project_workspaceId_id_key" ON "project"("workspaceId", "id");

-- AddForeignKey
ALTER TABLE "ecosystem" ADD CONSTRAINT "ecosystem_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ecosystem" ADD CONSTRAINT "ecosystem_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "externalSystem" ADD CONSTRAINT "externalSystem_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ecosystemNode" ADD CONSTRAINT "ecosystemNode_workspaceId_ecosystemId_fkey" FOREIGN KEY ("workspaceId", "ecosystemId") REFERENCES "ecosystem"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ecosystemNode" ADD CONSTRAINT "ecosystemNode_workspaceId_projectId_fkey" FOREIGN KEY ("workspaceId", "projectId") REFERENCES "project"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ecosystemNode" ADD CONSTRAINT "ecosystemNode_workspaceId_externalId_fkey" FOREIGN KEY ("workspaceId", "externalId") REFERENCES "externalSystem"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ecosystemDependency" ADD CONSTRAINT "ecosystemDependency_workspaceId_ecosystemId_consumerId_fkey" FOREIGN KEY ("workspaceId", "ecosystemId", "consumerId") REFERENCES "ecosystemNode"("workspaceId", "ecosystemId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ecosystemDependency" ADD CONSTRAINT "ecosystemDependency_workspaceId_ecosystemId_providerId_fkey" FOREIGN KEY ("workspaceId", "ecosystemId", "providerId") REFERENCES "ecosystemNode"("workspaceId", "ecosystemId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ecosystemDependency" ADD CONSTRAINT "ecosystemDependency_workspaceId_ecosystemId_analysisId_fkey" FOREIGN KEY ("workspaceId", "ecosystemId", "analysisId") REFERENCES "ecosystemAnalysis"("workspaceId", "ecosystemId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ecosystemDependencyRevision" ADD CONSTRAINT "ecosystemDependencyRevision_dependencyId_fkey" FOREIGN KEY ("dependencyId") REFERENCES "ecosystemDependency"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ecosystemDependencyRevision" ADD CONSTRAINT "ecosystemDependencyRevision_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ecosystemAnalysis" ADD CONSTRAINT "ecosystemAnalysis_workspaceId_ecosystemId_fkey" FOREIGN KEY ("workspaceId", "ecosystemId") REFERENCES "ecosystem"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ecosystemAnalysis" ADD CONSTRAINT "ecosystemAnalysis_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ecosystemAnalysis" ADD CONSTRAINT "ecosystemAnalysis_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "localMachine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
