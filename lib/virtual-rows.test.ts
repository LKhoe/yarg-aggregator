import { describe, expect, it } from "vitest";
import { MOBILE_ROW_HEIGHT, virtualRowPadding } from "./virtual-rows";

const row = (index: number, margin: number) => ({
  start: margin + index * MOBILE_ROW_HEIGHT,
  end: margin + (index + 1) * MOBILE_ROW_HEIGHT,
});

describe("MOBILE_ROW_HEIGHT", () => {
  it("is a whole number of CSS pixels, so rows never land on fractional device pixels", () => {
    expect(Number.isInteger(MOBILE_ROW_HEIGHT)).toBe(true);
  });
});

describe("virtualRowPadding", () => {
  it("is zero with nothing rendered", () => {
    expect(virtualRowPadding([], 4900, 685)).toEqual({ top: 0, bottom: 0 });
  });

  it("fills the rows above and below the rendered window", () => {
    const margin = 685;
    const items = [10, 11, 12, 13].map((i) => row(i, margin));
    const total = 100 * MOBILE_ROW_HEIGHT;
    expect(virtualRowPadding(items, total, margin)).toEqual({
      top: 10 * MOBILE_ROW_HEIGHT,
      bottom: (100 - 14) * MOBILE_ROW_HEIGHT,
    });
  });

  it("keeps the table height equal to every row at the fixed height", () => {
    const margin = 300;
    const count = 60;
    const items = [20, 21, 22].map((i) => row(i, margin));
    const { top, bottom } = virtualRowPadding(items, count * MOBILE_ROW_HEIGHT, margin);
    expect(top + items.length * MOBILE_ROW_HEIGHT + bottom).toBe(count * MOBILE_ROW_HEIGHT);
  });

  it("never returns a negative spacer while the margin is being re-measured", () => {
    const items = [row(0, 700)];
    expect(virtualRowPadding(items, MOBILE_ROW_HEIGHT, 720).top).toBe(0);
  });
});
