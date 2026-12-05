import { createHash } from "node:crypto";

export function digest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
      : item)).digest("hex");
}

export function assertDelegationGraph(edges: readonly { fromId: string; toId: string }[]) {
  const outgoing = new Map<string, string[]>();
  for (const edge of edges) {
    const next = outgoing.get(edge.fromId) ?? [];
    next.push(edge.toId);
    outgoing.set(edge.fromId, next);
  }
  const visiting = new Set<string>();
  const heights = new Map<string, number>();
  function height(id: string, depth: number): number {
    if (visiting.has(id)) throw new Error("DELEGATION_CYCLE");
    if (depth > 2) throw new Error("DELEGATION_DEPTH");
    const saved = heights.get(id);
    if (saved !== undefined) return saved;
    visiting.add(id);
    const result = Math.max(0, ...(outgoing.get(id) ?? []).map((next) => 1 + height(next, depth + 1)));
    visiting.delete(id);
    heights.set(id, result);
    return result;
  }
  for (const key of outgoing.keys()) if (height(key, 0) > 2) throw new Error("DELEGATION_DEPTH");
}

export const capabilities = ["READ", "SEARCH", "WRITE", "SHELL", "NETWORK", "DELEGATE", "SKILL", "MCP", "TEST"] as const;
export const denyTools = [{ action: "*", resource: "*", effect: "deny" }] as const;
export const identifierPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const windowsDevice = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/iu;

export function safeIdentifier(value: string) {
  return value.length <= 50 && identifierPattern.test(value) && !windowsDevice.test(value);
}

export function instructionWarnings(text: string) {
  return [
    [/\b(shell|powershell|bash|npm install|npx|curl|hook|mcp)\b/iu, "Menciona comandos, instalación, hooks o MCP."],
    [/\b(secret|secreto|password|contraseña|credential|token)\b/iu, "Menciona secretos o credenciales."],
    [/\b(ignore|ignora|override|exfiltr|outside|externa|write|escribe)/iu, "Revisar instrucciones que podrían ampliar el alcance."],
  ].flatMap(([pattern, message]) => (pattern as RegExp).test(text) ? [message as string] : []);
}

export function safeInstruction(text: string) {
  return !/\{(?:env|file)\s*:|[\u0000-\u0008\u000b\u000c\u000e-\u001f]/iu.test(text);
}

export function compileTeam(input: {
  agents: readonly { slug: string; kind: "PRIMARY" | "SUBAGENT" | "BOTH"; description: string; instructions: string;
    model: string | null; requested: readonly string[];
    skills: readonly { slug: string; name: string; description: string; instructions: string; digest: string }[] }[];
}) {
  const agents: Record<string, unknown> = {};
  const files: Record<string, string> = {};
  const skills = new Map<string, string>();
  for (const agent of input.agents) {
    const id = `map-project-${agent.slug}`;
    if (!safeIdentifier(agent.slug) || Object.hasOwn(agents, id)
      || [...agent.requested].some((value) => !(capabilities as readonly string[]).includes(value))
      || !safeInstruction(agent.description) || !safeInstruction(agent.instructions)) throw new Error("CONFIG_INVALID");
    agents[id] = {
      mode: agent.kind === "BOTH" ? "all" : agent.kind.toLowerCase(),
      description: agent.description,
      system: agent.instructions,
      ...(!agent.model ? {} : { model: agent.model }),
      permissions: denyTools,
    };
    for (const skill of agent.skills) {
      if (!safeIdentifier(skill.slug) || !/^[a-f0-9]{64}$/u.test(skill.digest)
        || [skill.name, skill.description, skill.instructions].some((text) => !safeInstruction(text))) throw new Error("SKILL_INVALID");
      const skillId = `map-${skill.slug}-${skill.digest.slice(0, 10)}`;
      if (skills.has(skillId) && skills.get(skillId) !== skill.digest) throw new Error("SKILL_COLLISION");
      skills.set(skillId, skill.digest);
      files[`.opencode/skills/${skillId}/SKILL.md`] = [
        "---", `name: ${JSON.stringify(skill.name)}`, `description: ${JSON.stringify(skill.description)}`,
        "metadata:", "  opencode/autoinvoke: false", "---", "", skill.instructions, "",
      ].join("\n");
    }
  }
  files[".opencode/opencode.json"] = `${JSON.stringify({
    $schema: "https://opencode.ai/config.json", agents,
  }, null, 2)}\n`;
  return { files, digest: digest(files), effective: denyTools, warnings: [
    "Todas las herramientas están denegadas en los artefactos administrativos.",
    "Skills descubiertas por ubicación; una asignación de plataforma no habilita la herramienta skill.",
    "Las delegaciones del manifiesto son declarativas.",
  ] };
}
