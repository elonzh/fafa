import { describe, expect, it } from "vitest";
import { FaFaError, hasErrors } from "../src/index";

describe("domain primitives", () => {
  it("detects blocking diagnostics", () => {
    expect(hasErrors([{ code: "X", severity: "warning", message: "warn" }])).toBe(false);
    expect(hasErrors([{ code: "X", severity: "error", message: "bad" }])).toBe(true);
  });

  it("keeps a stable error code", () => {
    const error = new FaFaError("CONFIG_INVALID", "invalid");
    expect(error.code).toBe("CONFIG_INVALID");
    expect(error.name).toBe("FaFaError");
  });
});
