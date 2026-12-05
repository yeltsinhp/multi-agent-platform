-- CreateEnum
CREATE TYPE "SpecialistKind" AS ENUM ('PRIMARY', 'SUBAGENT', 'BOTH', 'SKILL');

-- CreateEnum
CREATE TYPE "SpecialistStatus" AS ENUM ('DRAFT', 'ACTIVE', 'DISABLED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "SpecialistSource" AS ENUM ('MANUAL', 'ANALYZER_RECOMMENDATION', 'EXISTING_PROJECT', 'IMPORTED', 'TEMPLATE');

-- CreateTable
CREATE TABLE "specialistDefinition" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "projectId" TEXT,
    "createdById" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "kind" "SpecialistKind" NOT NULL,
    "source" "SpecialistSource" NOT NULL,
    "provenance" JSONB NOT NULL,
    "status" "SpecialistStatus" NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "specialistDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "specialistVersion" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "definitionId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "published" BOOLEAN NOT NULL,
    "content" JSONB NOT NULL,
    "digest" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "specialistVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "specialistAssignment" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "definitionId" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "specialistAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "specialistSkillLink" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "assignmentId" TEXT NOT NULL,
    "definitionId" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "specialistSkillLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "specialistDelegation" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "fromId" TEXT NOT NULL,
    "toId" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "restrictions" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "specialistDelegation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "specialistMaterialization" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "analysisId" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "definitionId" TEXT NOT NULL,
    "provenance" JSONB NOT NULL,

    CONSTRAINT "specialistMaterialization_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "specialistEvent" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "detail" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "specialistEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "teamManifest" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "document" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "teamManifest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "specialistDefinition_workspaceId_id_key" ON "specialistDefinition"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "specialistDefinition_workspaceId_slug_key" ON "specialistDefinition"("workspaceId", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "specialistVersion_workspaceId_id_key" ON "specialistVersion"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "specialistVersion_workspaceId_definitionId_id_key" ON "specialistVersion"("workspaceId", "definitionId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "specialistVersion_definitionId_version_key" ON "specialistVersion"("definitionId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "specialistAssignment_workspaceId_projectId_id_key" ON "specialistAssignment"("workspaceId", "projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "specialistAssignment_projectId_definitionId_key" ON "specialistAssignment"("projectId", "definitionId");

-- CreateIndex
CREATE UNIQUE INDEX "specialistSkillLink_assignmentId_definitionId_key" ON "specialistSkillLink"("assignmentId", "definitionId");

-- CreateIndex
CREATE UNIQUE INDEX "specialistDelegation_projectId_fromId_toId_key" ON "specialistDelegation"("projectId", "fromId", "toId");

-- CreateIndex
CREATE UNIQUE INDEX "specialistMaterialization_workspaceId_analysisId_reference_key" ON "specialistMaterialization"("workspaceId", "analysisId", "reference");

-- CreateIndex
CREATE INDEX "specialistEvent_workspaceId_targetId_createdAt_idx" ON "specialistEvent"("workspaceId", "targetId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "teamManifest_projectId_digest_key" ON "teamManifest"("projectId", "digest");

-- AddForeignKey
ALTER TABLE "specialistDefinition" ADD CONSTRAINT "specialistDefinition_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "specialistDefinition" ADD CONSTRAINT "specialistDefinition_workspaceId_projectId_fkey" FOREIGN KEY ("workspaceId", "projectId") REFERENCES "project"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "specialistDefinition" ADD CONSTRAINT "specialistDefinition_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "specialistVersion" ADD CONSTRAINT "specialistVersion_workspaceId_definitionId_fkey" FOREIGN KEY ("workspaceId", "definitionId") REFERENCES "specialistDefinition"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "specialistVersion" ADD CONSTRAINT "specialistVersion_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "specialistAssignment" ADD CONSTRAINT "specialistAssignment_workspaceId_projectId_fkey" FOREIGN KEY ("workspaceId", "projectId") REFERENCES "project"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "specialistAssignment" ADD CONSTRAINT "specialistAssignment_workspaceId_definitionId_versionId_fkey" FOREIGN KEY ("workspaceId", "definitionId", "versionId") REFERENCES "specialistVersion"("workspaceId", "definitionId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "specialistSkillLink" ADD CONSTRAINT "specialistSkillLink_workspaceId_projectId_assignmentId_fkey" FOREIGN KEY ("workspaceId", "projectId", "assignmentId") REFERENCES "specialistAssignment"("workspaceId", "projectId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "specialistSkillLink" ADD CONSTRAINT "specialistSkillLink_workspaceId_definitionId_versionId_fkey" FOREIGN KEY ("workspaceId", "definitionId", "versionId") REFERENCES "specialistVersion"("workspaceId", "definitionId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "specialistDelegation" ADD CONSTRAINT "specialistDelegation_workspaceId_projectId_fromId_fkey" FOREIGN KEY ("workspaceId", "projectId", "fromId") REFERENCES "specialistAssignment"("workspaceId", "projectId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "specialistDelegation" ADD CONSTRAINT "specialistDelegation_workspaceId_projectId_toId_fkey" FOREIGN KEY ("workspaceId", "projectId", "toId") REFERENCES "specialistAssignment"("workspaceId", "projectId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "specialistMaterialization" ADD CONSTRAINT "specialistMaterialization_workspaceId_definitionId_fkey" FOREIGN KEY ("workspaceId", "definitionId") REFERENCES "specialistDefinition"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "specialistEvent" ADD CONSTRAINT "specialistEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teamManifest" ADD CONSTRAINT "teamManifest_workspaceId_projectId_fkey" FOREIGN KEY ("workspaceId", "projectId") REFERENCES "project"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "specialistDelegation" ADD CONSTRAINT "specialistDelegation_distinct" CHECK ("fromId" <> "toId");

CREATE FUNCTION reject_specialist_version_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Las versiones de especialistas son inmutables';
END;
$$;

CREATE TRIGGER specialist_version_immutable BEFORE UPDATE ON "specialistVersion"
FOR EACH ROW EXECUTE FUNCTION reject_specialist_version_update();
