import { route } from "@/lib/api/route";
import {
  getLinkedAccount,
  hasRequiredScopes,
} from "@/lib/services/platform-auth";
import {
  SOURCE_IDS,
  getPlaylistSource,
} from "@/services/platforms/playlist-sources";

/** Per platform: whether the user linked it, plus the capabilities the dialog renders it by. */
export const GET = route(
  {
    label: "GET /api/import/accounts",
    auth: "user",
    failure: "Failed to fetch accounts",
  },
  async ({ user }) =>
    Promise.all(
      SOURCE_IDS.map(async (provider) => {
        const { capabilities } = getPlaylistSource(provider);
        const acc = await getLinkedAccount(user.id, provider);
        return {
          provider,
          linked: !!acc,
          // Username-only platforms need no scopes
          hasScopes: capabilities.needsUsername
            ? true
            : acc
              ? hasRequiredScopes(acc.scope, provider)
              : false,
          username: capabilities.needsUsername
            ? (acc?.accountId ?? null)
            : null,
          ...capabilities,
        };
      }),
    ),
);
