import { afterEach, describe, expect, it, vi } from "vitest";
import { emitFavoriteChange, onFavoriteChange, requestToggleFavorite } from "./favorites";

describe("favorite change events", () => {
  it("delivers a change to subscribers until they unsubscribe", () => {
    const target = new EventTarget();
    const listener = vi.fn();
    const off = onFavoriteChange(listener, target);

    emitFavoriteChange({ songId: "a", isFavorited: true }, target);
    off();
    emitFavoriteChange({ songId: "a", isFavorited: false }, target);

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith({ songId: "a", isFavorited: true });
  });
});

describe("requestToggleFavorite", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("posts the song id and returns the new state", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ songId: "a", isFavorited: true })));
    vi.stubGlobal("fetch", fetchMock);

    await expect(requestToggleFavorite("a")).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledWith("/api/favorites", expect.objectContaining({ method: "POST", body: '{"songId":"a"}' }));
  });

  it("throws on a failed response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 401 })));
    await expect(requestToggleFavorite("a")).rejects.toThrow();
  });
});
