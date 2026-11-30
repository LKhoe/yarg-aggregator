import { ApiError, route } from "@/lib/api/route";
import { generateAppleMusicDeveloperToken } from "@/lib/services/platform-auth";

export const GET = route(
  { label: "GET /api/import/apple-music/developer-token", auth: "user" },
  async () => {
    try {
      return { token: generateAppleMusicDeveloperToken() };
    } catch {
      throw new ApiError(503, "Apple Music is not configured on this server");
    }
  },
);
