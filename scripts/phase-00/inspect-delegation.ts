import { OpenCode } from "@opencode/client";
import { Service } from "@opencode/client/service";

const sessionID = process.argv[2];
if (sessionID === undefined) throw new Error("Uso: tsx inspect-delegation.ts <sessionID>");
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
console.log(JSON.stringify({ sessionID, evidence }, null, 2));
