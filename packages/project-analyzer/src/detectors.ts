import type { InventoryFile, TechnologyEvidence } from "./types.js";

export interface DetectorContext {
  files: readonly InventoryFile[];
  safeTextByPath: ReadonlyMap<string, string>;
}

export interface TechnologyDetector {
  id: string;
  detect(context: DetectorContext): TechnologyEvidence[];
}

const extensionLanguages: Record<string, string> = {
  ".ts": "TypeScript", ".tsx": "TypeScript", ".js": "JavaScript", ".jsx": "JavaScript",
  ".php": "PHP", ".py": "Python", ".java": "Java", ".kt": "Kotlin", ".go": "Go",
  ".rs": "Rust", ".rb": "Ruby", ".cs": "C#", ".swift": "Swift", ".dart": "Dart",
  ".scala": "Scala", ".r": "R", ".sql": "SQL", ".sh": "Shell", ".ps1": "PowerShell",
};

function evidence(
  name: string,
  category: TechnologyEvidence["category"],
  evidenceFile: string,
  observations: string,
  version: string | null = null,
  versionSource: TechnologyEvidence["versionSource"] = "UNKNOWN",
  confidence: TechnologyEvidence["confidence"] = "HIGH",
): TechnologyEvidence {
  return { name, category, version, versionSource, evidenceFile, confidence, observations };
}

export const extensionDetector: TechnologyDetector = {
  id: "extensions",
  detect({ files }) {
    const firstByLanguage = new Map<string, string>();
    for (const file of files) {
      const language = extensionLanguages[file.extension];
      if (language !== undefined && !firstByLanguage.has(language)) {
        firstByLanguage.set(language, file.relativePath);
      }
    }
    return [...firstByLanguage].map(([name, path]) =>
      evidence(name, "LANGUAGE", path, "Detectado por extensión; no demuestra runtime instalado"));
  },
};

function packageJsonDetector(context: DetectorContext, path: string): TechnologyEvidence[] {
  const text = context.safeTextByPath.get(path);
  if (text === undefined) return [evidence("Node.js ecosystem", "RUNTIME", path, "Existe package.json")];
  try {
    const manifest = JSON.parse(text) as Record<string, unknown>;
    const dependencies = {
      ...(typeof manifest.dependencies === "object" && manifest.dependencies !== null
        ? manifest.dependencies as Record<string, unknown> : {}),
      ...(typeof manifest.devDependencies === "object" && manifest.devDependencies !== null
        ? manifest.devDependencies as Record<string, unknown> : {}),
    };
    const result = [evidence("Node.js ecosystem", "RUNTIME", path, "Declarado por package.json")];
    const known: Record<string, [string, TechnologyEvidence["category"]]> = {
      next: ["Next.js", "FRAMEWORK"], react: ["React", "FRAMEWORK"],
      express: ["Express", "FRAMEWORK"], fastify: ["Fastify", "FRAMEWORK"],
      "@nestjs/core": ["NestJS", "FRAMEWORK"], vitest: ["Vitest", "TESTING"],
      jest: ["Jest", "TESTING"], prisma: ["Prisma", "DATABASE"],
      graphql: ["GraphQL", "FRAMEWORK"],
    };
    for (const [dependency, version] of Object.entries(dependencies).slice(0, 50)) {
      if (/^(?:@[\w-]+\/)?[\w.-]{1,100}$/u.test(dependency) && typeof version === "string") {
        const [name, category] = known[dependency] ?? [dependency, "DEPENDENCY"];
        const declaredVersion = /^[v\d^~<>=*.| x+-]{1,60}$/iu.test(version) ? version : null;
        result.push(evidence(
          name,
          category,
          path,
          "Dependencia declarada; no se comprobó instalación ni runtime",
          declaredVersion,
          declaredVersion === null ? "UNKNOWN" : "DECLARED",
        ));
      }
    }
    return result;
  } catch {
    return [evidence("Node.js ecosystem", "RUNTIME", path, "package.json no pudo interpretarse", null, "UNKNOWN", "LOW")];
  }
}

export const manifestDetector: TechnologyDetector = {
  id: "manifests",
  detect(context) {
    const result = context.files.filter(({ relativePath }) => /(?:^|\/)package\.json$/u.test(relativePath))
      .slice(0, 30).flatMap(({ relativePath }) => packageJsonDetector(context, relativePath));
    const byName: Record<string, [string, TechnologyEvidence["category"], string]> = {
      "composer.json": ["Composer/PHP", "TOOL", "Manifiesto Composer"],
      "pyproject.toml": ["Python", "LANGUAGE", "Manifiesto pyproject"],
      "requirements.txt": ["Python", "LANGUAGE", "Dependencias declaradas"],
      "pom.xml": ["Maven/Java", "TOOL", "Manifiesto Maven"],
      "build.gradle": ["Gradle/JVM", "TOOL", "Build Gradle"],
      "build.gradle.kts": ["Gradle/Kotlin", "TOOL", "Build Gradle Kotlin"],
      "go.mod": ["Go", "LANGUAGE", "Módulo Go"],
      "Cargo.toml": ["Rust/Cargo", "TOOL", "Manifiesto Cargo"],
      "Gemfile": ["Ruby/Bundler", "TOOL", "Manifiesto Bundler"],
      "pubspec.yaml": ["Dart/Flutter ecosystem", "TOOL", "Manifiesto pubspec"],
      "Package.swift": ["Swift Package Manager", "TOOL", "Manifiesto Swift"],
      "Dockerfile": ["Docker", "INFRASTRUCTURE", "Definición de imagen"],
      "compose.yaml": ["Docker Compose", "INFRASTRUCTURE", "Definición Compose"],
      "docker-compose.yml": ["Docker Compose", "INFRASTRUCTURE", "Definición Compose"],
    };
    for (const file of context.files) {
      const basename = file.relativePath.split("/").at(-1) ?? file.relativePath;
      const item = byName[basename];
      if (item !== undefined) result.push(evidence(item[0], item[1], file.relativePath, item[2]));
      if (file.extension === ".tf") {
        result.push(evidence("Terraform", "INFRASTRUCTURE", file.relativePath, "Archivo Terraform"));
      }
      if (file.extension === ".csproj") {
        result.push(evidence(".NET project", "FRAMEWORK", file.relativePath, "Archivo de proyecto MSBuild"));
      }
      if (/^\.github\/workflows\/.+\.ya?ml$/u.test(file.relativePath)) {
        result.push(evidence("GitHub Actions", "INFRASTRUCTURE", file.relativePath, "Workflow CI/CD"));
      }
    }
    const unique = new Map(result.map((item) => [`${item.name}\0${item.evidenceFile}`, item]));
    return [...unique.values()];
  },
};

export const defaultDetectors: readonly TechnologyDetector[] = [
  extensionDetector,
  manifestDetector,
];

export function detectTechnologies(
  context: DetectorContext,
  detectors: readonly TechnologyDetector[] = defaultDetectors,
): TechnologyEvidence[] {
  return detectors.flatMap((detector) => detector.detect(context));
}
