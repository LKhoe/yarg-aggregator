import { z } from "zod";
import { route } from "@/lib/api/route";
import { DeviceService } from "@/lib/services/device";

export const GET = route(
  { label: "GET /api/users/me/devices", auth: "user", failure: "Failed to fetch devices" },
  ({ user }) => DeviceService.getUserDevices(user.id),
);

export const POST = route(
  {
    label: "POST /api/users/me/devices",
    auth: "user",
    body: z.object({
      fingerprint: z.string({ error: "Fingerprint is required" }).min(1, "Fingerprint is required"),
      // Over-long or non-string values are trimmed / ignored, not rejected
      browser: z.unknown().optional().transform((v) => (typeof v === "string" ? v.slice(0, 200) : undefined)),
      os: z.unknown().optional().transform((v) => (typeof v === "string" ? v.slice(0, 100) : undefined)),
    }),
    failure: "Failed to trust device",
  },
  async ({ user, body }) => {
    const device = await DeviceService.trustDevice(user.id, body.fingerprint, body.browser, body.os);

    return {
      id: device.id,
      fingerprint: device.fingerprint,
      browser: device.browser,
      os: device.os,
      lastUsedAt: device.lastUsedAt,
      createdAt: device.createdAt,
    };
  },
);
