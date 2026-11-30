import { route } from "@/lib/api/route";
import { getAllInstallations } from "@/services/songs/installed";

export const GET = route(
  { label: "GET /api/installations", auth: "user", failure: "Failed to fetch installations" },
  async () => ({ installations: await getAllInstallations() }),
);
