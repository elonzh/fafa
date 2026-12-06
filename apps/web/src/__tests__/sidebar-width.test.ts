import { describe, expect, it } from "vitest";
import {
  SIDEBAR_DEFAULT_WIDTH,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
  clampSidebarWidth,
} from "../lib/sidebar-width";

describe("sidebar width clamping", () => {
  it("clamps widths to the min/max desktop range", () => {
    expect(clampSidebarWidth(120, 1440)).toBe(SIDEBAR_MIN_WIDTH);
    expect(clampSidebarWidth(340.6, 1440)).toBe(341);
    expect(clampSidebarWidth(700, 1440)).toBe(SIDEBAR_MAX_WIDTH);
    expect(clampSidebarWidth(Number.NaN, 1440)).toBe(SIDEBAR_DEFAULT_WIDTH);
  });

  it("limits maximum width proportionally on narrower viewports", () => {
    expect(clampSidebarWidth(480, 1024)).toBe(460);
    expect(clampSidebarWidth(480, 800)).toBe(360);
  });
});
