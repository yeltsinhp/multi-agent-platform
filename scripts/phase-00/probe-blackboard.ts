import { resolve } from "node:path";
import { FileBlackboard, type Blackboard } from "../../packages/core/src/blackboard.js";
import dependencies from "../../sandbox/ecosystem-demo/dependencies.json" with { type: "json" };
import { analyzeImpact } from "../../packages/core/src/impact.js";

const store = new FileBlackboard(resolve("blackboard", "runs", "phase-00"));
const impact = analyzeImpact(dependencies.projects, "frontend", ["frontend"]);
const now = (): string => new Date().toISOString();
const board: Blackboard = {
  objective: "Identificar dependencias transitivas desde frontend",
  acceptanceCriteria: ["incluye frontend, mg, ra y starlink-api", "modificación distinta de inspección"],
  findings: [`Inspeccionar: ${impact.inspect.join(", ")}`, `Modificar: ${impact.modify.join(", ")}`],
  agentResults: {},
  verification: "PENDING",
  rounds: 1,
  events: [{ at: now(), type: "analysis.started", actor: "analyst" }],
};
await store.publishAgentResult("analyst", board.findings.join("\n"));
board.agentResults.analyst = "Publicado en agents/analyst.md";
board.events.push({ at: now(), type: "analysis.published", actor: "analyst" });
const approved = ["frontend", "mg", "ra", "starlink-api"].every((id) => impact.inspect.includes(id))
  && impact.modify.length === 1 && impact.modify[0] === "frontend";
board.verification = approved ? "APPROVED" : "REJECTED";
await store.publishAgentResult("verifier", approved ? "APROBADO" : "RECHAZADO");
board.agentResults.verifier = "Publicado en agents/verifier.md";
board.events.push({ at: now(), type: approved ? "verification.approved" : "correction.requested", actor: "verifier" });
await store.save(board);
console.log(JSON.stringify(board, null, 2));
