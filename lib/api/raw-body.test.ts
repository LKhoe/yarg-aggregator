import { describe, it, expect } from "vitest";
import { readRawBody } from "./raw-body";

const req = (body: Uint8Array | null, headers: Record<string, string> = {}) =>
  new Request("http://x/", { method: "PUT", body, headers, duplex: "half" } as RequestInit);

describe("readRawBody", () => {
  it("reads a body within the limit", async () => {
    const buf = await readRawBody(req(new Uint8Array([1, 2, 3])), 3);
    expect([...buf]).toEqual([1, 2, 3]);
  });

  it("rejects a declared length over the limit before reading", async () => {
    await expect(readRawBody(req(new Uint8Array(2), { "content-length": "10" }), 5)).rejects.toMatchObject({ status: 413 });
  });

  it("rejects a stream longer than the limit", async () => {
    await expect(readRawBody(req(new Uint8Array(10)), 5)).rejects.toMatchObject({ status: 413 });
  });

  it("rejects an empty body", async () => {
    await expect(readRawBody(req(null), 5)).rejects.toMatchObject({ status: 400 });
  });
});
