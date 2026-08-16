import {describe, expect, it} from "vitest";

import {okToolResult, projectToolResultForModel} from "../../src/tool/index.js";

describe("projectToolResultForModel", () => {
  it("keeps UI display metadata out of the model transcript", () => {
    const projected = projectToolResultForModel(
      okToolResult("Done.", {value: "useful"}, {preview: "duplicate UI output"}),
    );

    expect(projected).toContain("useful");
    expect(projected).not.toContain("duplicate UI output");
  });

  it("bounds oversized results with an explicit truncation envelope", () => {
    const projected = projectToolResultForModel(
      okToolResult("Large.", {text: "x".repeat(10_000)}),
      500,
    );
    const parsed = JSON.parse(projected) as {truncated: boolean; originalLength: number};

    expect(parsed.truncated).toBe(true);
    expect(parsed.originalLength).toBeGreaterThan(500);
    expect(projected.length).toBeLessThanOrEqual(520);
  });
});
