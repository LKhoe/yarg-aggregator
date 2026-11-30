import { route, ApiError } from "@/lib/api/route";
import { idParams } from "@/lib/api/schemas";
import { DeviceService } from "@/lib/services/device";

export const DELETE = route(
  { label: "DELETE /api/users/me/devices/[id]", auth: "user", params: idParams, failure: "Failed to revoke device" },
  async ({ user, params: { id: deviceId } }) => {
    const success = await DeviceService.revokeDevice(deviceId, user.id);

    if (!success) throw new ApiError(404, "Device not found");

    return { success: true };
  },
);
