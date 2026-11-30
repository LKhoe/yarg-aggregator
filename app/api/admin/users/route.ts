import { z } from "zod";
import { route } from "@/lib/api/route";
import { lenientInt } from "@/lib/api/schemas";
import { UserService } from "@/lib/services/user";

export const GET = route(
  {
    label: "GET /api/admin/users",
    auth: { role: "admin" },
    query: z.object({
      q: z.string().optional(),
      limit: lenientInt(20, 1, 100),
      offset: lenientInt(0, 0),
    }),
    failure: "Failed to fetch users",
  },
  async ({ query: { q, limit, offset } }) => {
    const result = q ? await UserService.searchUsers(q, limit, offset) : await UserService.getAllUsers(limit, offset);

    return {
      users: result.users.map((u) => ({
        id: u.id,
        email: u.email,
        name: u.name,
        emailVerified: u.emailVerified,
        createdAt: u.createdAt,
        profile: {
          displayName: u.profile.displayName,
          avatarUrl: u.profile.avatarUrl,
          role: u.profile.role,
        },
      })),
      total: result.total,
      limit,
      offset,
    };
  },
);
