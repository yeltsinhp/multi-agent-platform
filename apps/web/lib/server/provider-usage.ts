import type { Prisma } from "@multi-agent-platform/database";

export const workFamilies = ["PROJECT", "ECOSYSTEM", "IMPACT", "COLLABORATION", "ORCHESTRATION"] as const;
type Family = typeof workFamilies[number];

export async function readFamilyUsage(tx: Prisma.TransactionClient, workspaceId: string, days: number) {
  const since = new Date(Date.now() - days * 86_400_000);
  const summaries = await tx.$queryRaw<{ family: Family; status: string; jobs: number; reserved: number; elapsedMs: number | null }[]>`
    WITH jobs AS (
      SELECT 'PROJECT' AS family, status, "modelRequestCount", "createdAt", "completedAt" FROM "projectAnalysis"
      WHERE "workspaceId" = ${workspaceId} AND "createdAt" >= ${since}
      UNION ALL SELECT CASE WHEN kind::text = 'IMPACT' THEN 'IMPACT' ELSE 'ECOSYSTEM' END,
        status, "modelRequestCount", "createdAt", "completedAt" FROM "ecosystemAnalysis"
      WHERE "workspaceId" = ${workspaceId} AND "createdAt" >= ${since}
      UNION ALL SELECT CASE WHEN "orchestrationPlanId" IS NULL THEN 'COLLABORATION' ELSE 'ORCHESTRATION' END,
        status, "modelRequestCount", "createdAt", "completedAt" FROM "collaborationExecution"
      WHERE "workspaceId" = ${workspaceId} AND "createdAt" >= ${since}
    ) SELECT family, status::text, count(*)::int AS jobs, sum("modelRequestCount")::int AS reserved,
      round(sum(extract(epoch FROM ("completedAt" - "createdAt")) * 1000))::float8 AS "elapsedMs"
    FROM jobs GROUP BY family, status ORDER BY family, status
  `;
  const turnGroups = await tx.$queryRaw<{ family: Family; kind: string; status: string; provider: string | null;
    model: string | null; provenance: string; turns: number; durationMs: number | null }[]>`
    SELECT CASE WHEN j."orchestrationPlanId" IS NULL THEN 'COLLABORATION' ELSE 'ORCHESTRATION' END AS family,
      t.kind, t.status::text,
      coalesce(t.model->'effective'->>'providerID', t.model->>'providerID') AS provider,
      coalesce(t.model->'effective'->>'id', t.model->>'id') AS model,
      CASE WHEN jsonb_typeof(t.model->'effective') = 'object' THEN 'EFFECTIVE'
        WHEN t.model->>'id' IS NOT NULL THEN 'RESOLVED' ELSE 'UNKNOWN' END AS provenance,
      count(*)::int AS turns,
      round(sum(extract(epoch FROM (t."completedAt" - t."startedAt")) * 1000))::float8 AS "durationMs"
    FROM "collaborationTurn" t JOIN "collaborationExecution" j ON j.id = t."executionId" AND j."workspaceId" = t."workspaceId"
    WHERE j."workspaceId" = ${workspaceId} AND j."createdAt" >= ${since} AND t."startedAt" IS NOT NULL
    GROUP BY 1, 2, 3, 4, 5, 6 ORDER BY 1, 2, 3, 4, 5, 6
  `;
  const recoveries = await tx.$queryRaw<{ family: Family; count: number }[]>`
    WITH approvals AS (
      SELECT CASE WHEN j."orchestrationPlanId" IS NULL THEN 'COLLABORATION' ELSE 'ORCHESTRATION' END AS family
      FROM "providerEvent" e JOIN "collaborationExecution" j ON j.id = e."executionId" AND j."machineId" = e."machineId"
      WHERE j."workspaceId" = ${workspaceId} AND j."createdAt" >= ${since} AND e.kind = 'WORK_RECOVERY_AUTHORIZED'
      UNION ALL SELECT 'PROJECT' FROM "projectAnalysis" j JOIN "projectAnalysisEvent" e ON j.id = e."analysisId"
      WHERE j."workspaceId" = ${workspaceId} AND j."createdAt" >= ${since} AND e.type = 'model.recovery_authorized'
      UNION ALL SELECT CASE WHEN j.kind::text = 'IMPACT' THEN 'IMPACT' ELSE 'ECOSYSTEM' END
      FROM "ecosystemAnalysis" j CROSS JOIN LATERAL jsonb_array_elements(j.events) e
      WHERE j."workspaceId" = ${workspaceId} AND j."createdAt" >= ${since} AND e->>'type' = 'model.recovery_authorized'
    ) SELECT family, count(*)::int FROM approvals GROUP BY family
  `;
  const analysisResponses = await tx.$queryRaw<{ family: Family; provider: string; model: string; responses: number }[]>`
    WITH observed AS (
      SELECT 'PROJECT' AS family, j.id AS job, e.detail->>'sessionId' AS session,
        e.detail->>'stage' AS phase, e.detail->'effectiveModel' AS model
      FROM "projectAnalysis" j JOIN "projectAnalysisEvent" e ON e."analysisId" = j.id
      WHERE j."workspaceId" = ${workspaceId} AND j."createdAt" >= ${since} AND e.type = 'model.responded'
      UNION ALL
      SELECT CASE WHEN j.kind::text = 'IMPACT' THEN 'IMPACT' ELSE 'ECOSYSTEM' END, j.id,
        e->>'sessionId', e->>'role', e->'effectiveModel'
      FROM "ecosystemAnalysis" j CROSS JOIN LATERAL jsonb_array_elements(j.events) e
      WHERE j."workspaceId" = ${workspaceId} AND j."createdAt" >= ${since} AND e->>'type' = 'model.responded'
    ), unique_responses AS (
      SELECT DISTINCT family, job, session, phase, model->>'providerID' AS provider, model->>'id' AS model
      FROM observed WHERE session IS NOT NULL AND phase IS NOT NULL
        AND model->>'providerID' ~ '^[[:alnum:]_.:-]{1,150}$' AND model->>'id' ~ '^[[:alnum:]_./:-]{1,150}$'
    ) SELECT family, provider, model, count(*)::int AS responses
      FROM unique_responses GROUP BY family, provider, model ORDER BY family, provider, model
  `;
  return { since, days, periodBasis: "JOB_CREATED_AT", families: workFamilies.map((family) => {
    const states = summaries.filter((row) => row.family === family);
    const reserved = states.reduce((total, row) => total + row.reserved, 0);
    const responses = analysisResponses.filter((row) => row.family === family).reduce((total, row) => total + row.responses, 0);
    const native = turnGroups.filter((row) => row.family === family);
    const accepted = native.filter((row) => row.status === "COMPLETED").reduce((total, row) => total + row.turns, 0);
    return { family, states, jobs: states.reduce((total, row) => total + row.jobs, 0),
      reserved, observedResponses: responses + native.filter((row) => row.provenance === "EFFECTIVE").reduce((total, row) => total + row.turns, 0),
      acceptedNativeTurns: accepted, acceptedNativeCorrections: native.filter((row) => row.status === "COMPLETED" && row.kind === "CORRECT")
        .reduce((total, row) => total + row.turns, 0),
      actualAttempts: null,
      recoveries: recoveries.find((row) => row.family === family)?.count ?? 0 };
  }), turnGroups, analysisResponses,
  limitations: ["Las reservas canónicas provienen del contador del trabajo. Los turnos son una vista separada y no se suman a las reservas.",
    "La duración de trabajos mide tiempo transcurrido; la de turnos solo incluye registros con inicio y fin.",
    "No se infieren tokens, costes, cuota, intentos internos ni modelos ausentes de registros históricos."] };
}
