import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { OpenCode } from "@opencode/client";
import { Service } from "@opencode/client/service";
import { createLocalOnlyFetch } from "@multi-agent-platform/opencode-adapter";

const path = resolve(import.meta.dirname, "../../artifacts/phase-05-opencode-validation.json");
const evidence = JSON.parse(await readFile(path, "utf8"));
assert(typeof evidence.sessionId === "string" && /^ses_[\w]+$/u.test(evidence.sessionId));
const endpoint = await Service.ensure({ version: (version) => version.startsWith("2.") });
const client = OpenCode.make({ baseUrl: endpoint.url, headers: Service.headers(endpoint), fetch: createLocalOnlyFetch(fetch) });
const context = (sessionID: string) => client.session.context({ sessionID }, { signal: AbortSignal.timeout(5000) });
const messages = await context(evidence.sessionId);
const loaded = messages.find((message) => message.type === "skill" && message.skill === evidence.skill.id);
assert(loaded?.type === "skill");
assert.equal(loaded.text.includes("MAP_SKILL_VERIFIED"), true);
const calls = messages.flatMap((message) => message.type === "assistant"
  ? message.content.flatMap((part) => part.type === "tool" ? [part.name] : []) : []);
assert.deepEqual(calls, []);
const parent = await context(evidence.delegation.parentSessionId);
const delegationTools = parent.flatMap((message) => message.type === "assistant"
  ? message.content.flatMap((part) => part.type === "tool" ? [part.name] : []) : []);
assert.deepEqual(delegationTools, ["subagent"]);
const child = evidence.delegation.children[0];
assert(parent.some((message) => message.type === "synthetic" && message.metadata?.source === "subagent"
  && message.metadata.childID === child.sessionID && message.metadata.state === "completed"));
const childMessages = await context(child.sessionID);
assert(!childMessages.some((message) => message.type === "assistant" && message.content.some((part) => part.type === "tool")));
assert.equal(evidence.skill.responseMatches, true);
assert.deepEqual(evidence.effectiveModel, evidence.model.model);
assert.equal(evidence.delegation.status, "VERIFIED");
evidence.status = "VERIFIED";
evidence.skill.activationObserved = true;
evidence.skill.messageId = loaded.id;
evidence.skill.observationSource = "SESSION_CONTEXT";
evidence.toolCalls = calls;
evidence.delegation.toolObserved = true;
evidence.delegation.children[0].toolCalls = [];
evidence.delegation.syntheticCompletedObserved = true;
delete evidence.toolsDenied;
await writeFile(path, `${JSON.stringify(evidence, null, 2)}\n`);
console.log("Contextos propios: skill cargada, delegación única y resultado hijo verificados sin nuevos prompts.");
