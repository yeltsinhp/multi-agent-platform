CREATE TYPE "WorkspaceStatus" AS ENUM ('ACTIVE', 'ARCHIVED');
CREATE TYPE "WorkspaceRole" AS ENUM ('OWNER', 'MEMBER');
CREATE TYPE "MembershipStatus" AS ENUM ('ACTIVE', 'INACTIVE');
CREATE TYPE "ProjectLifecycleStage" AS ENUM ('EXISTING', 'NEW', 'MIGRATING', 'UNKNOWN');
CREATE TYPE "ProjectClassificationMode" AS ENUM ('AUTO_DETECT', 'DECLARED');
CREATE TYPE "ProjectStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

CREATE TABLE "workspace" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "category" TEXT,
    "status" "WorkspaceStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3),
    CONSTRAINT "workspace_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "workspace_archive_consistency" CHECK (
      ("status" = 'ACTIVE' AND "archivedAt" IS NULL)
      OR ("status" = 'ARCHIVED' AND "archivedAt" IS NOT NULL)
    )
);

CREATE TABLE "workspaceMembership" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "WorkspaceRole" NOT NULL DEFAULT 'MEMBER',
    "status" "MembershipStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "workspaceMembership_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "workspacePreference" (
    "userId" TEXT NOT NULL,
    "activeWorkspaceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "workspacePreference_pkey" PRIMARY KEY ("userId")
);

CREATE TABLE "project" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "localPath" TEXT NOT NULL,
    "normalizedPath" TEXT NOT NULL,
    "projectPurpose" TEXT,
    "declaredArchitecture" TEXT,
    "architectureTags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "classificationMode" "ProjectClassificationMode" NOT NULL DEFAULT 'AUTO_DETECT',
    "lifecycleStage" "ProjectLifecycleStage" NOT NULL DEFAULT 'UNKNOWN',
    "pathVerificationStatus" TEXT NOT NULL DEFAULT 'NOT_VERIFIED',
    "analysisStatus" TEXT NOT NULL DEFAULT 'NOT_ANALYZED',
    "status" "ProjectStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3),
    CONSTRAINT "project_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "project_path_status_phase_02" CHECK ("pathVerificationStatus" = 'NOT_VERIFIED'),
    CONSTRAINT "project_analysis_status_phase_02" CHECK ("analysisStatus" = 'NOT_ANALYZED'),
    CONSTRAINT "project_archive_consistency" CHECK (
      ("status" = 'ACTIVE' AND "archivedAt" IS NULL)
      OR ("status" = 'ARCHIVED' AND "archivedAt" IS NOT NULL)
    ),
    CONSTRAINT "project_classification_consistency" CHECK (
      ("classificationMode" = 'AUTO_DETECT' AND "declaredArchitecture" IS NULL AND cardinality("architectureTags") = 0)
      OR "classificationMode" = 'DECLARED'
    )
);

CREATE INDEX "workspace_status_idx" ON "workspace"("status");
CREATE INDEX "workspace_slug_idx" ON "workspace"("slug");
CREATE UNIQUE INDEX "workspaceMembership_workspaceId_userId_key" ON "workspaceMembership"("workspaceId", "userId");
CREATE INDEX "workspaceMembership_userId_status_idx" ON "workspaceMembership"("userId", "status");
CREATE INDEX "workspaceMembership_workspaceId_status_idx" ON "workspaceMembership"("workspaceId", "status");
CREATE INDEX "workspacePreference_activeWorkspaceId_idx" ON "workspacePreference"("activeWorkspaceId");
CREATE UNIQUE INDEX "project_workspaceId_slug_key" ON "project"("workspaceId", "slug");
CREATE UNIQUE INDEX "project_workspaceId_normalizedPath_key" ON "project"("workspaceId", "normalizedPath");
CREATE INDEX "project_workspaceId_status_idx" ON "project"("workspaceId", "status");
CREATE INDEX "project_workspaceId_analysisStatus_idx" ON "project"("workspaceId", "analysisStatus");

ALTER TABLE "workspaceMembership"
ADD CONSTRAINT "workspaceMembership_workspaceId_fkey"
FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "workspaceMembership"
ADD CONSTRAINT "workspaceMembership_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "user"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "workspacePreference"
ADD CONSTRAINT "workspacePreference_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "user"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "workspacePreference"
ADD CONSTRAINT "workspacePreference_activeWorkspaceId_fkey"
FOREIGN KEY ("activeWorkspaceId") REFERENCES "workspace"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "project"
ADD CONSTRAINT "project_workspaceId_fkey"
FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
