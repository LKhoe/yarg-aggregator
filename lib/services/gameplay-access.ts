import type { NextRequest } from "next/server";
import type { GameplayEvent, Role } from "@/lib/db/schema";
import { shareBinding, shareCookieName, shareSecret, verifyShareAccess } from "@/lib/services/gameplay-share";

const STAFF: Role[] = ["moderator", "admin"];

export function isGameplayStaff(user: { profile: { role: Role } } | null): boolean {
  return Boolean(user && STAFF.includes(user.profile.role));
}

/** Staff see every event; anyone else needs the access cookie of a shared event (gameplay-share.ts). */
export function canViewEvent(
  request: NextRequest,
  user: { profile: { role: Role } } | null,
  event: Pick<GameplayEvent, "id" | "shareToken" | "shareKeyHash">,
): boolean {
  if (isGameplayStaff(user)) return true;
  const cookie = request.cookies.get(shareCookieName(event.id))?.value;
  return verifyShareAccess(shareSecret(), cookie, event.id, shareBinding(event));
}
