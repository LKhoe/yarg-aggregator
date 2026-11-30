import { z } from "zod";
import { decode as decodeHtml } from "he";
import { route, ApiError } from "@/lib/api/route";
import { RATE_LIMIT_POLICIES } from "@/lib/services/rate-limit";

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]/g, "");
}

async function fetchFromLyricsOvh(
  artist: string,
  song: string,
): Promise<string | null> {
  try {
    const res = await fetch(
      `https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(song)}`,
      { signal: AbortSignal.timeout(8000) },
    );
    if (!res.ok) return null;
    const json = await res.json();
    return json.lyrics?.replace(/\n{2}/g, "\n").trim() || null;
  } catch {
    return null;
  }
}

async function fetchFromLrcLib(
  artist: string,
  song: string,
): Promise<{ plain: string; synced?: string } | null> {
  try {
    const res = await fetch(
      `https://lrclib.net/api/search?track_name=${encodeURIComponent(song)}&artist_name=${encodeURIComponent(artist)}`,
      { signal: AbortSignal.timeout(8000) },
    );
    if (!res.ok) return null;
    const json = await res.json();
    const hit = json?.[0];
    if (!hit?.plainLyrics) return null;
    return {
      plain: hit.plainLyrics.trim(),
      synced: hit.syncedLyrics?.trim() || undefined,
    };
  } catch {
    return null;
  }
}

async function fetchFromVagalume(
  artist: string,
  song: string,
): Promise<string | null> {
  try {
    const url = `https://www.vagalume.com.br/${slugify(artist)}/${slugify(song)}.html`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const html = await res.text();

    const match = html.match(/<div[^>]*id="lyrics"[^>]*>([\s\S]*?)<\/div>/i);
    if (!match) return null;

    const raw = match[1].replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "");

    return decodeHtml(raw).trim() || null;
  } catch {
    return null;
  }
}

export const GET = route(
  {
    label: "GET /api/music/lyrics",
    auth: "user",
    rateLimit: RATE_LIMIT_POLICIES.lyrics,
    query: z
      .object({ song: z.string().trim().optional(), artist: z.string().trim().optional() })
      .refine((q) => q.song && q.artist, "song and artist are required"),
  },
  async ({ query }) => {
    const song = query.song!;
    const artist = query.artist!;

    const ovhResult = await fetchFromLyricsOvh(artist, song);
    if (ovhResult) return { lyrics: ovhResult, source: "lyrics.ovh" };

    const lrcResult = await fetchFromLrcLib(artist, song);
    if (lrcResult) {
      return { lyrics: lrcResult.plain, syncedLyrics: lrcResult.synced, source: "lrclib.net" };
    }

    const vagalumeResult = await fetchFromVagalume(artist, song);
    if (vagalumeResult) return { lyrics: vagalumeResult, source: "vagalume.com.br" };

    throw new ApiError(404, "Lyrics not found");
  },
);
