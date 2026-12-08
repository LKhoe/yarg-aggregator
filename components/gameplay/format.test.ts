import { describe, it, expect } from "vitest";
import { formatEventDate, formatEventTitle } from "./format";

describe("formatEventTitle", () => {
  const date = "2026-12-10";

  it("is the place and the numeric date in the viewer's locale", () => {
    expect(formatEventTitle("en", "Bar do Zé", date)).toBe("Bar do Zé · 12/10/2026");
    expect(formatEventTitle("pt-BR", "Bar do Zé", date)).toBe("Bar do Zé · 10/12/2026");
    expect(formatEventTitle("de", "Bar do Zé", date)).toBe("Bar do Zé · 10.12.2026");
    expect(formatEventTitle("ja", "Bar do Zé", date)).toBe("Bar do Zé · 2026/12/10");
  });

  it("trims the place and falls back to the date alone", () => {
    expect(formatEventTitle("en", "  Casa  ", date)).toBe("Casa · 12/10/2026");
    expect(formatEventTitle("en", " ", date)).toBe("12/10/2026");
  });

  it("keeps the day on the 1st (no shift from UTC midnight)", () => {
    expect(formatEventTitle("pt-BR", "Casa", "2027-01-01")).toBe("Casa · 01/01/2027");
  });
});

describe("formatEventDate", () => {
  it("is the day in full, without a time", () => {
    expect(formatEventDate("en", "2026-12-10")).toBe("December 10, 2026");
    expect(formatEventDate("pt-BR", "2026-12-10")).toBe("10 de dezembro de 2026");
  });
});
