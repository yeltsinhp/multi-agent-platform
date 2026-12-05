import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { platform } from "node:os";
import { resolve } from "node:path";

export interface LocalMachineIdentity {
  id: string;
  name: string;
  platform: NodeJS.Platform;
  createdAt: string;
}

function statePath(stateDirectory?: string): string {
  return resolve(stateDirectory ?? process.env.MAP_LOCAL_STATE_DIR ?? ".local", "machine.json");
}

function valid(value: unknown): value is LocalMachineIdentity {
  return typeof value === "object"
    && value !== null
    && "id" in value
    && typeof value.id === "string"
    && /^[0-9a-f-]{36}$/iu.test(value.id)
    && "name" in value
    && typeof value.name === "string"
    && "platform" in value
    && typeof value.platform === "string"
    && "createdAt" in value
    && typeof value.createdAt === "string";
}

export async function loadLocalMachineIdentity(
  stateDirectory?: string,
): Promise<LocalMachineIdentity | null> {
  try {
    const parsed: unknown = JSON.parse(await readFile(statePath(stateDirectory), "utf8"));
    if (!valid(parsed)) throw new Error("La identidad local persistida no es válida");
    return parsed;
  } catch (error) {
    if (
      typeof error === "object"
      && error !== null
      && "code" in error
      && error.code === "ENOENT"
    ) return null;
    throw error;
  }
}

export async function ensureLocalMachineIdentity(
  options: { stateDirectory?: string; name?: string } = {},
): Promise<LocalMachineIdentity> {
  const existing = await loadLocalMachineIdentity(options.stateDirectory);
  if (existing !== null) return existing;
  const path = statePath(options.stateDirectory);
  await mkdir(resolve(path, ".."), { recursive: true });
  const identity: LocalMachineIdentity = {
    id: randomUUID(),
    name: options.name?.trim() || "Máquina local",
    platform: platform(),
    createdAt: new Date().toISOString(),
  };
  const temporary = `${path}.${randomUUID()}.tmp`;
  await writeFile(temporary, `${JSON.stringify(identity, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
  await rename(temporary, path);
  return identity;
}
