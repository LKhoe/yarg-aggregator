import { NextResponse } from "next/server";
import { z } from "zod";
import { APIError } from "better-auth";
import { auth } from "@/lib/auth";
import { route, ApiError } from "@/lib/api/route";
import { UserService } from "@/lib/services/user";
import { ALLOWED_LOCALES, isValidHttpsUrl } from "@/lib/validation";

export const GET = route({ label: "GET /api/users/me", auth: "user" }, async ({ user }) => {
  const userData = await UserService.getById(user.id);

  if (!userData) throw new ApiError(404, "User not found");

  return {
    id: userData.id,
    email: userData.email,
    name: userData.name,
    emailVerified: userData.emailVerified,
    createdAt: userData.createdAt,
    profile: {
      displayName: userData.profile.displayName,
      avatarUrl: userData.profile.avatarUrl,
      role: userData.profile.role,
      preferredLanguage: userData.profile.preferredLanguage,
    },
  };
});

const AVATAR_ERROR = "avatarUrl must be a valid HTTPS URL";
const NAME_LENGTH_ERROR = "Display name must be between 2 and 30 characters";

const patchBody = z.object({
  avatarUrl: z.string({ error: AVATAR_ERROR }).refine(isValidHttpsUrl, AVATAR_ERROR).nullish(),
  preferredLanguage: z.enum(ALLOWED_LOCALES, { error: "Invalid language" }).nullish(),
  displayName: z
    .string({ error: NAME_LENGTH_ERROR })
    .min(2, NAME_LENGTH_ERROR)
    .max(30, NAME_LENGTH_ERROR)
    // Only allow alphanumeric, underscores, and hyphens
    .regex(/^[a-zA-Z0-9_-]+$/, "Display name can only contain letters, numbers, underscores, and hyphens")
    .optional(),
});

export const PATCH = route(
  { label: "PATCH /api/users/me", auth: "user", body: patchBody, failure: "Failed to update profile" },
  async ({ user, body }) => {
    let updated;
    try {
      // `null` clears avatarUrl / preferredLanguage (the service spreads it into the update); its type omits it
      updated = await UserService.updateProfile(user.id, body as Parameters<typeof UserService.updateProfile>[1]);
    } catch (error) {
      if (error instanceof Error && error.message === "Display name already taken") {
        throw new ApiError(409, error.message);
      }
      throw error;
    }

    if (!updated) throw new Error("Profile update returned nothing");

    return {
      displayName: updated.displayName,
      avatarUrl: updated.avatarUrl,
      role: updated.role,
      preferredLanguage: updated.preferredLanguage,
    };
  },
);

export const DELETE = route(
  { label: "DELETE /api/users/me", auth: "user", failure: "Failed to delete account" },
  async ({ request }) => {
    try {
      const { headers, response } = await auth.api.deleteUser({
        headers: request.headers,
        body: {},
        returnHeaders: true,
      });

      const res = NextResponse.json(response);
      const setCookies =
        typeof headers.getSetCookie === "function"
          ? headers.getSetCookie()
          : ([headers.get("set-cookie")].filter(Boolean) as string[]);
      for (const cookie of setCookies) {
        res.headers.append("set-cookie", cookie);
      }
      return res;
    } catch (error) {
      if (error instanceof APIError) {
        const code = (error.body as { code?: string } | undefined)?.code;
        if (code === "SESSION_EXPIRED") {
          throw new ApiError(401, "Please sign in again to delete your account", { code });
        }
        throw new ApiError(error.statusCode ?? 500, "Failed to delete account");
      }
      throw error;
    }
  },
);
