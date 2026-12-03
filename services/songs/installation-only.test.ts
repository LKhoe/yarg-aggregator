import { describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import { installationOnlySongs } from "./installation-only";

describe("installationOnlySongs", () => {
  const { sql, params } = installationOnlySongs(drizzle.mock(), "inst-1").toSQL();

  it("selects the installation's songs", () => {
    expect(sql).toMatch(/from "installation_song" inner join "song"/);
    expect(sql).toMatch(/"installation_song"\."installation_id" = \$1/);
    expect(params[0]).toBe("inst-1");
  });

  it("keeps songs with a cover", () => {
    expect(sql).toMatch(/\("song"\."album_image_url" is null or "song"\."album_image_url" = \$2\)/);
    expect(params[1]).toBe("");
  });

  it("keeps songs with a download URL (from a provider)", () => {
    expect(sql).toMatch(
      /not exists \(select 1 from "download_url" where "download_url"\."song_id" = "song"\."id"\)/,
    );
  });

  it("keeps songs linked to another installation", () => {
    expect(sql).toMatch(
      /not exists \(select 1 from "installation_song" "other_link" where \("other_link"\."song_id" = "song"\."id" and "other_link"\."installation_id" <> \$3\)\)/,
    );
    expect(params[2]).toBe("inst-1");
  });
});
