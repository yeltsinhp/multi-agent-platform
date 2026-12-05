import { lstat, mkdir, mkdtemp, realpath, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

export async function writeSpecialistSandbox(files: Record<string, string>) {
  const paths = Object.keys(files);
  if (!paths.includes(".opencode/opencode.json") || paths.length > 801 || paths.some((path) =>
    path !== ".opencode/opencode.json" && !/^\.opencode\/skills\/map-[a-z0-9-]+-[a-f0-9]{10}\/SKILL\.md$/u.test(path))) {
    throw new Error("Rutas de exportación incompatibles");
  }
  const cwd = process.cwd();
  const root = resolve(cwd, ["web", "worker"].some((app) => cwd.endsWith(join("apps", app))) ? "../.." : ".", "sandbox");
  if ((await lstat(root)).isSymbolicLink() || resolve(await realpath(root)).toLowerCase() !== resolve(root).toLowerCase())
    throw new Error("Raíz de sandbox no válida");
  const directory = await mkdtemp(join(root, "phase-05-export-"));
  for (const [path, value] of Object.entries(files)) {
    const target = join(directory, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, value, { flag: "wx" });
  }
  return directory;
}
