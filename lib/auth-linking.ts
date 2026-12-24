import type { BetterAuthOptions } from "better-auth";

/**
 * How sign-in providers attach to users, kept free of DB imports so the rules can be tested.
 *
 * Spotify never confirms that an e-mail belongs to the person who typed it (its API docs say so), so
 * its e-mail must not identify anyone here: matching by it would let a Spotify account registered
 * with somebody else's address sign in as that user, admin included. The user row therefore gets a
 * placeholder address, like Last.fm's, and Spotify accounts are found only by their Spotify id.
 */
export function mapSpotifyProfile(profile: { id: string }) {
  return { email: `${profile.id.toLowerCase()}@spotify.local`, emailVerified: false };
}

/**
 * Implicit linking (signing in with the same e-mail) works for Google and Apple, which verify it.
 * Spotify can't match by e-mail (above); a signed-in user attaches it with `linkSocial` (playlist
 * import), and that needs the provider in `trustedProviders` and `allowDifferentEmails`. Neither
 * weakens sign-in: `allowDifferentEmails` only applies to `linkSocial`, inside a live session.
 */
export const accountLinking = {
  enabled: true,
  trustedProviders: ["google", "spotify", "apple"],
  allowDifferentEmails: true,
  // Users who signed up with a password before it was removed have emailVerified=false (no
  // verification mail was ever sent). Without this, Better Auth refuses to attach the Google/Apple
  // sign-in to that existing user ("account not linked").
  requireLocalEmailVerified: false,
} satisfies NonNullable<BetterAuthOptions["account"]>["accountLinking"];
