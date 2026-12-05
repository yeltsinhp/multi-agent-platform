import { getPrisma } from "@multi-agent-platform/database";
import { getActiveWorkspace } from "./workspace-context.ts";

export async function getDashboardMetrics(userId: string) {
  const database = getPrisma();
  const [workspaceCount, activeWorkspace] = await Promise.all([
    database.workspaceMembership.count({
      where: {
        userId,
        status: "ACTIVE",
        workspace: { status: "ACTIVE" },
      },
    }),
    getActiveWorkspace(userId, database),
  ]);
  if (activeWorkspace === null) {
    return {
      workspaceCount,
      activeWorkspace: null,
      activeProjects: 0,
      pendingAnalysis: 0,
      pendingVerification: 0,
      archivedProjects: 0,
    };
  }
  const [
    activeProjects,
    pendingAnalysis,
    pendingVerification,
    archivedProjects,
  ] = await Promise.all([
    database.project.count({
      where: { workspaceId: activeWorkspace.id, status: "ACTIVE" },
    }),
    database.project.count({
      where: {
        workspaceId: activeWorkspace.id,
        status: "ACTIVE",
        analysisStatus: "NOT_ANALYZED",
      },
    }),
    database.project.count({
      where: {
        workspaceId: activeWorkspace.id,
        status: "ACTIVE",
        pathVerificationStatus: "NOT_VERIFIED",
      },
    }),
    database.project.count({
      where: { workspaceId: activeWorkspace.id, status: "ARCHIVED" },
    }),
  ]);
  return {
    workspaceCount,
    activeWorkspace,
    activeProjects,
    pendingAnalysis,
    pendingVerification,
    archivedProjects,
  };
}
