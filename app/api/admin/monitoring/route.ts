import { route } from "@/lib/api/route";
import { getQueueStats, getDbStats, getErrors } from "@/lib/monitoring";

export const GET = route(
  { label: "GET /api/admin/monitoring", auth: { role: "admin" }, failure: "Failed to fetch monitoring data" },
  async () => {
    const [queue, db, errors] = await Promise.all([getQueueStats(), getDbStats(), getErrors()]);
    return { queue, db, errors };
  },
);
