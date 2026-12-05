import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { OpenCode } from "@opencode/client";
import { Service } from "@opencode/client/service";
import { ModelResolver } from "../../packages/opencode-adapter/src/index.js";

const endpoint = await Service.ensure({ version: (version) => version.startsWith("2.") });
const client = OpenCode.make({ baseUrl: endpoint.url, headers: Service.headers(endpoint) });
const directory = resolve("sandbox", "monolith-demo");
const { model } = await new ModelResolver(client.model, directory).resolve(process.env.OPENCODE_MODEL);
const session = await client.session.create({
  title: "phase-00-cancel",
  model,
  agent: "phase-00-orchestrator",
  location: { directory },
});
const eventController = new AbortController();
const eventTypes: string[] = [];
const executionId = `cancellation-${new Date().toISOString().replaceAll(/[:.]/g, "-")}`;
const consumeEvents = async (): Promise<void> => {
  try {
    for await (const event of client.event.subscribe({
      types: [
        "session.execution.started",
        "session.execution.interrupted",
        "session.execution.succeeded",
        "session.idle",
      ],
      signal: eventController.signal,
    })) {
      if (JSON.stringify(event).includes(session.id)) eventTypes.push(event.type);
    }
  } catch (error) {
    if (!eventController.signal.aborted) throw error;
  }
};
const consumer = consumeEvents();
await client.session.prompt({
  sessionID: session.id,
  text: "Lee PROJECT_ID.txt, analiza su formato detalladamente y luego responde. No modifiques archivos.",
});
let activeBefore = false;
for (let attempt = 0; attempt < 40 && !activeBefore; attempt += 1) {
  activeBefore = Object.hasOwn(await client.session.active(), session.id);
  if (!activeBefore) await new Promise((resolvePromise) => setTimeout(resolvePromise, 25));
}
const requestedAt = new Date().toISOString();
const interrupted = await client.session.interrupt({ sessionID: session.id });
await new Promise((resolvePromise) => setTimeout(resolvePromise, 250));
const activeAfter = Object.hasOwn(await client.session.active(), session.id);
eventController.abort();
await consumer;
const evidence = {
  sessionId: session.id,
  executionId,
  stateBefore: activeBefore ? "RUNNING" : "NOT_ACTIVE",
  requestedAt,
  activeBefore,
  activeAfter,
  interruptResponse: interrupted,
  eventTypes,
  stateAfter: activeAfter ? "RUNNING" : "CANCELLED",
  finalResult: activeBefore && interrupted.interrupted && !activeAfter ? "CANCELLED" : "NOT_VERIFIED",
  resourcesReleased: !activeAfter && eventController.signal.aborted,
};
await mkdir(resolve("artifacts"), { recursive: true });
await writeFile(
  resolve("artifacts", "cancellation-evidence.json"),
  `${JSON.stringify(evidence, null, 2)}\n`,
  "utf8",
);
console.log(JSON.stringify(evidence, null, 2));
if (evidence.finalResult !== "CANCELLED") process.exitCode = 1;
