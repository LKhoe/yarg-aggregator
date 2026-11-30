import { PlaylistMatcherService } from "@/lib/services/playlist-matcher";
import type { ExternalTrack } from "./playlist-source";

/** The response shape of the import routes that match external tracks against our songs. */
export async function matchExternalTracks(tracks: ExternalTrack[]) {
  const results = await PlaylistMatcherService.matchTracks(tracks);
  const matchedCount = results.filter((r) => r.match !== null).length;
  return { results, matchedCount, unmatchedCount: results.length - matchedCount, totalCount: results.length };
}
