import { describe, expect, it } from "vitest";
import { analyzeImpact } from "../../packages/core/src/impact.js";

describe("análisis de impacto", () => {
  it("separa inspección transitiva de modificación", () => {
    const result = analyzeImpact([
      { id: "frontend", dependsOn: ["mg"] },
      { id: "mg", dependsOn: ["ra"] },
      { id: "ra", dependsOn: ["external"] },
      { id: "external", dependsOn: [], external: true },
    ], "frontend", ["frontend", "ra", "external"]);
    expect(result.inspect).toEqual(["frontend", "mg", "ra", "external"]);
    expect(result.modify).toEqual(["frontend", "ra"]);
  });
});
