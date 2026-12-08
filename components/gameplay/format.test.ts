import { describe, it, expect } from "vitest";
import { formatEventTitle } from "./format";

describe("formatEventTitle", () => {
  // Midday UTC so the calendar day is the same in any test time zone
  const startsAt = "2026-12-10T12:00:00.000Z";

  it("is the place and the numeric date in the viewer's locale", () => {
    expect(formatEventTitle("en", "Bar do Zé", startsAt)).toBe("Bar do Zé · 12/10/2026");
    expect(formatEventTitle("pt-BR", "Bar do Zé", startsAt)).toBe("Bar do Zé · 10/12/2026");
    expect(formatEventTitle("de", "Bar do Zé", startsAt)).toBe("Bar do Zé · 10.12.2026");
    expect(formatEventTitle("ja", "Bar do Zé", startsAt)).toBe("Bar do Zé · 2026/12/10");
  });

  it("trims the place and falls back to the date alone", () => {
    expect(formatEventTitle("en", "  Casa  ", startsAt)).toBe("Casa · 12/10/2026");
    expect(formatEventTitle("en", " ", startsAt)).toBe("12/10/2026");
  });
});
