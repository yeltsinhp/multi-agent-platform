import type { getPrisma } from "@multi-agent-platform/database";

export async function cleanupSpecialists(database: ReturnType<typeof getPrisma>, workspaceIds: string[]) {
  const where = { workspaceId: { in: workspaceIds } };
  await database.specialistDelegation.deleteMany({ where });
  await database.specialistSkillLink.deleteMany({ where });
  await database.specialistAssignment.deleteMany({ where });
  await database.specialistMaterialization.deleteMany({ where });
  await database.specialistEvent.deleteMany({ where });
  await database.teamManifest.deleteMany({ where });
  await database.specialistVersion.deleteMany({ where });
  await database.specialistDefinition.deleteMany({ where });
}
