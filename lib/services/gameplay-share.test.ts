import { describe, it, expect } from "vitest";
import {
  SHARE_COOKIE_DAYS,
  dummyVerify,
  hashShareKey,
  isShareToken,
  newShareToken,
  shareBinding,
  shareCookieName,
  signShareAccess,
  verifyShareAccess,
  verifyShareKey,
} from "./gameplay-share";

const SECRET = "test-secret";

describe("share keys", () => {
  it("verifies the right key, ignoring case and spaces", async () => {
    const hash = await hashShareKey("Yarg2026");
    expect(hash).not.toContain("yarg2026");
    expect(await verifyShareKey("yarg2026", hash)).toBe(true);
    expect(await verifyShareKey("  YARG2026 ", hash)).toBe(true);
  });

  it("rejects a wrong key and a malformed hash", async () => {
    const hash = await hashShareKey("yarg2026");
    expect(await verifyShareKey("yarg2025", hash)).toBe(false);
    expect(await verifyShareKey("yarg2026", "plain:yarg2026")).toBe(false);
  });

  it("salts every hash", async () => {
    expect(await hashShareKey("same")).not.toBe(await hashShareKey("same"));
  });

  it("the dummy check never passes", async () => {
    expect(await dummyVerify("anything")).toBe(false);
  });
});

describe("share tokens", () => {
  it("are 22 url-safe characters", () => {
    const token = newShareToken();
    expect(isShareToken(token)).toBe(true);
    expect(isShareToken("short")).toBe(false);
    expect(isShareToken("../../../../etc/passwd/xx")).toBe(false);
  });
});

describe("access cookies", () => {
  const event = { shareToken: "tok", shareKeyHash: "hash" };
  const binding = shareBinding(event)!;
  const now = Date.UTC(2026, 11, 7);

  it("accept a cookie signed for this event and binding", () => {
    const cookie = signShareAccess(SECRET, "e1", binding, now);
    expect(verifyShareAccess(SECRET, cookie, "e1", binding, now)).toBe(true);
  });

  it("reject another event, another link or key, another secret", () => {
    const cookie = signShareAccess(SECRET, "e1", binding, now);
    expect(verifyShareAccess(SECRET, cookie, "e2", binding, now)).toBe(false);
    expect(verifyShareAccess(SECRET, cookie, "e1", shareBinding({ ...event, shareToken: "new" }), now)).toBe(false);
    expect(verifyShareAccess(SECRET, cookie, "e1", shareBinding({ ...event, shareKeyHash: "new" }), now)).toBe(false);
    expect(verifyShareAccess("other", cookie, "e1", binding, now)).toBe(false);
  });

  it("reject an unshared event, an expired or a tampered cookie", () => {
    const cookie = signShareAccess(SECRET, "e1", binding, now);
    expect(verifyShareAccess(SECRET, cookie, "e1", shareBinding({ shareToken: null, shareKeyHash: null }), now)).toBe(false);
    expect(verifyShareAccess(SECRET, cookie, "e1", binding, now + (SHARE_COOKIE_DAYS + 1) * 86400_000)).toBe(false);
    const [exp, sig] = cookie.split(".");
    expect(verifyShareAccess(SECRET, `${Number(exp) + 1000}.${sig}`, "e1", binding, now)).toBe(false);
    expect(verifyShareAccess(SECRET, undefined, "e1", binding, now)).toBe(false);
    expect(verifyShareAccess(SECRET, "garbage", "e1", binding, now)).toBe(false);
  });

  it("cookie names are safe", () => {
    expect(shareCookieName("abc-123")).toBe("gp_abc-123");
    expect(shareCookieName("a;b=c")).toBe("gp_abc");
  });
});
