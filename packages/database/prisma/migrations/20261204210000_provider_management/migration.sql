CREATE TABLE "providerObservation" (
  "machineId" TEXT PRIMARY KEY REFERENCES "localMachine"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "checkedAt" TIMESTAMP(3) NOT NULL,
  "snapshot" JSONB NOT NULL
);
CREATE TABLE "providerEvent" (
  "id" TEXT PRIMARY KEY,
  "machineId" TEXT NOT NULL REFERENCES "localMachine"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "kind" TEXT NOT NULL,
  "source" TEXT NOT NULL,
  "code" TEXT,
  "executionId" TEXT,
  "retryNotBefore" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "providerEvent_machineId_createdAt_idx" ON "providerEvent"("machineId", "createdAt");
CREATE TABLE "connectionProfile" (
  "id" TEXT PRIMARY KEY,
  "workspaceId" TEXT NOT NULL REFERENCES "workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "name" TEXT NOT NULL,
  "providerId" TEXT NOT NULL,
  "preferredModel" TEXT,
  "selected" BOOLEAN NOT NULL DEFAULT FALSE,
  "archivedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "connectionProfile_workspaceId_archivedAt_idx" ON "connectionProfile"("workspaceId", "archivedAt");
CREATE UNIQUE INDEX "connectionProfile_current_workspace_idx" ON "connectionProfile"("workspaceId") WHERE "selected" AND "archivedAt" IS NULL;
