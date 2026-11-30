import { z } from "zod";
import { route, ApiError } from "@/lib/api/route";
import { idParams } from "@/lib/api/schemas";
import { UserService } from "@/lib/services/user";
import { SessionService } from "@/lib/services/session";

export const PATCH = route(
  {
    label: "PATCH /api/admin/users/[id]",
    auth: { role: "admin" },
    params: idParams,
    body: z.object({
      role: z.enum(["user", "moderator", "admin"], { error: "Invalid role. Must be user, moderator, or admin" }),
    }),
    failure: "Failed to update role",
  },
  async ({ user, params: { id: userId }, body: { role } }) => {
    // Prevent changing own role
    if (userId === user.id) throw new ApiError(400, "Cannot change your own role");

    const updated = await UserService.updateRole(userId, role);
    if (!updated) throw new ApiError(404, "User not found");

    // Invalidate all sessions for the user when role changes
    await SessionService.invalidateAllUserSessions(userId);

    return {
      id: userId,
      role: updated.role,
      message: "Role updated. User sessions have been invalidated.",
    };
  },
);

export const DELETE = route(
  {
    label: "DELETE /api/admin/users/[id]",
    auth: { role: "admin" },
    params: idParams,
    failure: "Failed to delete user",
  },
  async ({ user, params: { id: userId } }) => {
    // Prevent deleting self
    if (userId === user.id) throw new ApiError(400, "Cannot delete your own account from admin panel");

    const success = await UserService.deleteUser(userId);
    if (!success) throw new ApiError(404, "User not found");

    return { success: true };
  },
);
