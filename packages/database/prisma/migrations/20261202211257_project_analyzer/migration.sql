-- CreateEnum
CREATE TYPE "LocalMachineStatus" AS ENUM ('ACTIVE', 'INACTIVE');

ALTER TABLE "project" DROP CONSTRAINT "project_path_status_phase_02";
ALTER TABLE "project" DROP CONSTRAINT "project_analysis_status_phase_02";
ALTER TABLE "project" ADD CONSTRAINT "project_path_status_phase_03" CHECK (
  "pathVerificationStatus" IN ('NOT_VERIFIED', 'VERIFIED', 'NOT_FOUND', 'ACCESS_DENIED', 'INVALID', 'UNSUPPORTED')
);
ALTER TABLE "project" ADD CONSTRAINT "project_analysis_status_phase_03" CHECK (
  "analysisStatus" IN ('NOT_ANALYZED', 'QUEUED', 'ANALYZING', 'ANALYZED', 'PARTIAL', 'FAILED', 'BLOCKED', 'OUTDATED')
);

-- CreateEnum
CREATE TYPE "ProjectLocationStatus" AS ENUM ('NOT_VERIFIED', 'VERIFIED', 'NOT_FOUND', 'ACCESS_DENIED', 'INVALID', 'UNSUPPORTED');

-- CreateEnum
CREATE TYPE "ProjectAccessGrantStatus" AS ENUM ('REQUESTED', 'ACTIVE', 'REVOKED', 'INVALIDATED');

-- CreateEnum
CREATE TYPE "ProjectAccessScope" AS ENUM ('VERIFY_LOCATION', 'INVENTORY_FILES', 'READ_ALLOWED_FILES', 'ANALYZE_ALLOWED_INFORMATION', 'TRANSMIT_SANITIZED_EVIDENCE');

-- CreateEnum
CREATE TYPE "ProjectAnalysisMode" AS ENUM ('LOCAL_INVENTORY', 'INTELLIGENT');

-- CreateEnum
CREATE TYPE "ProjectAnalysisStatus" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'PARTIAL', 'FAILED', 'CANCELLED', 'BLOCKED');

-- CreateEnum
CREATE TYPE "ProjectAnalysisStage" AS ENUM ('VALIDATING', 'SCANNING', 'ANALYZING', 'VERIFYING', 'CORRECTING', 'PROPOSING_AGENTS', 'FINALIZING');

-- CreateEnum
CREATE TYPE "AnalysisVerificationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'PARTIAL', 'NOT_APPLICABLE');

-- CreateEnum
CREATE TYPE "AnalysisInternalRole" AS ENUM ('PROJECT_ANALYST', 'PROJECT_VERIFIER', 'AGENT_ARCHITECT');

-- CreateTable
CREATE TABLE "localMachine" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "status" "LocalMachineStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "localMachine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "projectLocation" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "machineId" TEXT NOT NULL,
    "registeredPath" TEXT NOT NULL,
    "canonicalPath" TEXT,
    "status" "ProjectLocationStatus" NOT NULL DEFAULT 'NOT_VERIFIED',
    "platform" TEXT NOT NULL,
    "verificationDigest" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "lastCheckedAt" TIMESTAMP(3),
    "failureReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "projectLocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "projectAccessGrant" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "authorizedById" TEXT,
    "status" "ProjectAccessGrantStatus" NOT NULL DEFAULT 'REQUESTED',
    "scopes" "ProjectAccessScope"[],
    "allowAiProcessing" BOOLEAN NOT NULL DEFAULT false,
    "authorizationDigest" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "authorizedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "projectAccessGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "projectAnalysis" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "accessGrantId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "mode" "ProjectAnalysisMode" NOT NULL,
    "status" "ProjectAnalysisStatus" NOT NULL DEFAULT 'PENDING',
    "stage" "ProjectAnalysisStage" NOT NULL DEFAULT 'VALIDATING',
    "verificationStatus" "AnalysisVerificationStatus" NOT NULL DEFAULT 'PENDING',
    "inventoryFingerprint" TEXT,
    "inventory" JSONB,
    "report" JSONB,
    "checkpoint" JSONB,
    "limitations" TEXT[],
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "correctionRounds" INTEGER NOT NULL DEFAULT 0,
    "modelRequestCount" INTEGER NOT NULL DEFAULT 0,
    "leaseToken" TEXT,
    "leaseExpiresAt" TIMESTAMP(3),
    "workerId" TEXT,
    "cancelRequestedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "projectAnalysis_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "projectAnalysisEvidence" (
    "id" TEXT NOT NULL,
    "analysisId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "relativePath" TEXT,
    "digest" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "projectAnalysisEvidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "projectAnalysisFinding" (
    "id" TEXT NOT NULL,
    "analysisId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "confidence" TEXT NOT NULL,
    "scope" TEXT,
    "evidenceIds" TEXT[],
    "verificationStatus" "AnalysisVerificationStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "projectAnalysisFinding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "projectAnalysisEvent" (
    "id" TEXT NOT NULL,
    "analysisId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "detail" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "projectAnalysisEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "projectAnalysisSession" (
    "id" TEXT NOT NULL,
    "analysisId" TEXT NOT NULL,
    "role" "AnalysisInternalRole" NOT NULL,
    "sessionId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "projectAnalysisSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agentRecommendation" (
    "id" TEXT NOT NULL,
    "analysisId" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "necessity" TEXT NOT NULL,
    "objective" TEXT NOT NULL,
    "responsibilities" TEXT[],
    "technologies" TEXT[],
    "modules" TEXT[],
    "evidenceIds" TEXT[],
    "tools" TEXT[],
    "minimumPermissions" TEXT[],
    "restrictions" TEXT[],
    "requiredSkills" TEXT[],
    "delegations" TEXT[],
    "completionCriteria" TEXT[],
    "reuseAssessment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agentRecommendation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "skillRecommendation" (
    "id" TEXT NOT NULL,
    "analysisId" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "objective" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "agentIdentifiers" TEXT[],
    "evidenceIds" TEXT[],
    "reuseAssessment" TEXT,
    "requirements" TEXT[],
    "restrictions" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "skillRecommendation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "projectClassificationConfirmation" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "analysisId" TEXT NOT NULL,
    "confirmedById" TEXT NOT NULL,
    "detectedArchitecture" TEXT,
    "detectedTags" TEXT[],
    "confirmedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "projectClassificationConfirmation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "localMachine_status_idx" ON "localMachine"("status");

-- CreateIndex
CREATE INDEX "projectLocation_workspaceId_status_idx" ON "projectLocation"("workspaceId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "projectLocation_projectId_machineId_key" ON "projectLocation"("projectId", "machineId");

-- CreateIndex
CREATE UNIQUE INDEX "projectLocation_machineId_canonicalPath_key" ON "projectLocation"("machineId", "canonicalPath");

-- CreateIndex
CREATE INDEX "projectAccessGrant_workspaceId_projectId_status_idx" ON "projectAccessGrant"("workspaceId", "projectId", "status");

-- CreateIndex
CREATE INDEX "projectAccessGrant_locationId_status_idx" ON "projectAccessGrant"("locationId", "status");

-- CreateIndex
CREATE INDEX "projectAnalysis_status_leaseExpiresAt_createdAt_idx" ON "projectAnalysis"("status", "leaseExpiresAt", "createdAt");

-- CreateIndex
CREATE INDEX "projectAnalysis_workspaceId_projectId_createdAt_idx" ON "projectAnalysis"("workspaceId", "projectId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "projectAnalysis_projectId_version_key" ON "projectAnalysis"("projectId", "version");

-- CreateIndex
CREATE INDEX "projectAnalysisEvidence_analysisId_kind_idx" ON "projectAnalysisEvidence"("analysisId", "kind");

-- CreateIndex
CREATE INDEX "projectAnalysisFinding_analysisId_category_idx" ON "projectAnalysisFinding"("analysisId", "category");

-- CreateIndex
CREATE UNIQUE INDEX "projectAnalysisEvent_analysisId_sequence_key" ON "projectAnalysisEvent"("analysisId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "projectAnalysisSession_sessionId_key" ON "projectAnalysisSession"("sessionId");

-- CreateIndex
CREATE UNIQUE INDEX "projectAnalysisSession_analysisId_role_key" ON "projectAnalysisSession"("analysisId", "role");

-- CreateIndex
CREATE UNIQUE INDEX "agentRecommendation_analysisId_identifier_key" ON "agentRecommendation"("analysisId", "identifier");

-- CreateIndex
CREATE UNIQUE INDEX "skillRecommendation_analysisId_identifier_key" ON "skillRecommendation"("analysisId", "identifier");

-- CreateIndex
CREATE INDEX "projectClassificationConfirmation_workspaceId_projectId_con_idx" ON "projectClassificationConfirmation"("workspaceId", "projectId", "confirmedAt");

-- CreateIndex
CREATE UNIQUE INDEX "projectClassificationConfirmation_projectId_analysisId_key" ON "projectClassificationConfirmation"("projectId", "analysisId");

-- AddForeignKey
ALTER TABLE "projectLocation" ADD CONSTRAINT "projectLocation_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projectLocation" ADD CONSTRAINT "projectLocation_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projectLocation" ADD CONSTRAINT "projectLocation_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "localMachine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projectAccessGrant" ADD CONSTRAINT "projectAccessGrant_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projectAccessGrant" ADD CONSTRAINT "projectAccessGrant_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projectAccessGrant" ADD CONSTRAINT "projectAccessGrant_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "projectLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projectAccessGrant" ADD CONSTRAINT "projectAccessGrant_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projectAccessGrant" ADD CONSTRAINT "projectAccessGrant_authorizedById_fkey" FOREIGN KEY ("authorizedById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projectAnalysis" ADD CONSTRAINT "projectAnalysis_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projectAnalysis" ADD CONSTRAINT "projectAnalysis_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projectAnalysis" ADD CONSTRAINT "projectAnalysis_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "projectLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projectAnalysis" ADD CONSTRAINT "projectAnalysis_accessGrantId_fkey" FOREIGN KEY ("accessGrantId") REFERENCES "projectAccessGrant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projectAnalysis" ADD CONSTRAINT "projectAnalysis_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projectAnalysisEvidence" ADD CONSTRAINT "projectAnalysisEvidence_analysisId_fkey" FOREIGN KEY ("analysisId") REFERENCES "projectAnalysis"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projectAnalysisFinding" ADD CONSTRAINT "projectAnalysisFinding_analysisId_fkey" FOREIGN KEY ("analysisId") REFERENCES "projectAnalysis"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projectAnalysisEvent" ADD CONSTRAINT "projectAnalysisEvent_analysisId_fkey" FOREIGN KEY ("analysisId") REFERENCES "projectAnalysis"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projectAnalysisSession" ADD CONSTRAINT "projectAnalysisSession_analysisId_fkey" FOREIGN KEY ("analysisId") REFERENCES "projectAnalysis"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agentRecommendation" ADD CONSTRAINT "agentRecommendation_analysisId_fkey" FOREIGN KEY ("analysisId") REFERENCES "projectAnalysis"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "skillRecommendation" ADD CONSTRAINT "skillRecommendation_analysisId_fkey" FOREIGN KEY ("analysisId") REFERENCES "projectAnalysis"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projectClassificationConfirmation" ADD CONSTRAINT "projectClassificationConfirmation_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projectClassificationConfirmation" ADD CONSTRAINT "projectClassificationConfirmation_analysisId_fkey" FOREIGN KEY ("analysisId") REFERENCES "projectAnalysis"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projectClassificationConfirmation" ADD CONSTRAINT "projectClassificationConfirmation_confirmedById_fkey" FOREIGN KEY ("confirmedById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "projectLocation" ADD CONSTRAINT "projectLocation_verification_consistency" CHECK (
  ("status" = 'VERIFIED' AND "canonicalPath" IS NOT NULL AND "verificationDigest" IS NOT NULL AND "verifiedAt" IS NOT NULL)
  OR "status" <> 'VERIFIED'
);
ALTER TABLE "projectAccessGrant" ADD CONSTRAINT "projectAccessGrant_state_consistency" CHECK (
  ("status" = 'REQUESTED' AND "authorizedAt" IS NULL AND "revokedAt" IS NULL)
  OR ("status" = 'ACTIVE' AND "authorizedById" IS NOT NULL AND "authorizedAt" IS NOT NULL
      AND "authorizationDigest" IS NOT NULL AND "revokedAt" IS NULL)
  OR ("status" IN ('REVOKED', 'INVALIDATED') AND "revokedAt" IS NOT NULL)
);
ALTER TABLE "projectAnalysis" ADD CONSTRAINT "projectAnalysis_limits" CHECK (
  "attempt" >= 0 AND "attempt" <= 3
  AND "correctionRounds" >= 0 AND "correctionRounds" <= 2
  AND "modelRequestCount" >= 0 AND "modelRequestCount" <= 8
);
