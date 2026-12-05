import { OpenCode } from "@opencode/client";
import { Service } from "@opencode/client/service";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const sessionID = process.argv[2] ?? "ses_dcbbf9441fferLBLO7DgzVsuQn";
const endpoint = await Service.ensure({ version: (version) => version.startsWith("2.") });
const client = OpenCode.make({ baseUrl: endpoint.url, headers: Service.headers(endpoint) });
const context = await client.session.context({ sessionID });
type Evidence =
  | {
      type: "assistant";
      text: string;
      tools: string[];
      subagents: Array<{ status: string; sessionID: string | null }>;
    }
  | { type: "subagent-result"; childID: string; agent: string; state: string };
const evidence: Evidence[] = context.flatMap<Evidence>((message) => {
  if (message.type === "assistant") {
    const text = message.content
      .filter((part) => part.type === "text")
      .map((part) => part.text)
      .join("\n");
    const subagents = message.content.flatMap((part) => {
      if (part.type !== "tool" || part.name !== "subagent") return [];
      const state = part.state as { status?: string; metadata?: { sessionID?: string } };
      return [{ status: state.status ?? "unknown", sessionID: state.metadata?.sessionID ?? null }];
    });
    const tools = message.content.flatMap((part) => part.type === "tool" ? [part.name] : []);
    return [{ type: "assistant", text, tools, subagents }];
  }
  if (message.type === "synthetic" && message.metadata?.source === "subagent") {
    return [{
      type: "subagent-result",
      childID: String(message.metadata.childID),
      agent: String(message.metadata.agent),
      state: String(message.metadata.state),
    }];
  }
  return [];
});
const childIDs = [...new Set(evidence.flatMap((entry) =>
  entry.type === "subagent-result" ? [entry.childID] : []))];
const children = await Promise.all(childIDs.map(async (childID) => {
  const childContext = await client.session.context({ sessionID: childID });
  const tools = childContext.flatMap((message) =>
    message.type === "assistant"
      ? message.content.flatMap((part) => part.type === "tool" ? [part.name] : [])
      : []);
  const result = childContext.findLast((message) => message.type === "assistant");
  const text = result?.type === "assistant"
    ? result.content.filter((part) => part.type === "text").map((part) => part.text).join("\n")
    : "";
  const synthetic = evidence.find((entry) =>
    entry.type === "subagent-result" && entry.childID === childID);
  return {
    sessionId: childID,
    role: synthetic?.type === "subagent-result" ? synthetic.agent : "unknown",
    state: synthetic?.type === "subagent-result" ? synthetic.state : "unknown",
    tools,
    skillUsed: tools.includes("skill"),
    result: text,
  };
}));
const artifact = {
  generatedAt: new Date().toISOString(),
  parentSessionId: sessionID,
  parentRole: "phase-00-orchestrator",
  delegationToolObserved: evidence.some((entry) =>
    entry.type === "assistant" && entry.tools.includes("subagent")),
  children,
  parentEvidence: evidence,
  verified: children.length === 2
    && children.every((child) => child.state === "completed")
    && children.some((child) => child.role === "phase-00-analyst" && child.skillUsed)
    && children.some((child) => child.role === "phase-00-verifier"),
};
await mkdir(resolve("artifacts"), { recursive: true });
await writeFile(
  resolve("artifacts", "delegation-evidence.json"),
  `${JSON.stringify(artifact, null, 2)}\n`,
  "utf8",
);
console.log(JSON.stringify(artifact, null, 2));
if (!artifact.verified) process.exitCode = 1;
