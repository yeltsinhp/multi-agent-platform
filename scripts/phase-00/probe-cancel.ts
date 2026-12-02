import { resolve } from "node:path";
import { OpenCode } from "@opencode/client";
import { Service } from "@opencode/client/service";

const endpoint = await Service.ensure({ version: (version) => version.startsWith("2.") });
const client = OpenCode.make({ baseUrl: endpoint.url, headers: Service.headers(endpoint) });
const session = await client.session.create({
  title: "phase-00-cancel",
  model: { providerID: "openai", id: "gpt-5.6-sol" },
  agent: "phase-00-orchestrator",
  location: { directory: resolve("sandbox", "monolith-demo") },
});
const eventController = new AbortController();
const eventTypes: string[] = [];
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
await new Promise((resolvePromise) => setTimeout(resolvePromise, 250));
const activeBefore = Object.hasOwn(await client.session.active(), session.id);
const interrupted = await client.session.interrupt({ sessionID: session.id });
await new Promise((resolvePromise) => setTimeout(resolvePromise, 250));
const activeAfter = Object.hasOwn(await client.session.active(), session.id);
eventController.abort();
await consumer;
console.log(JSON.stringify({
  sessionId: session.id,
  activeBefore,
  activeAfter,
  interruptResponse: interrupted,
  eventTypes,
}, null, 2));
