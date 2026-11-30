import type { Metadata } from "next";
import { isValidHttpsUrl } from "@/lib/validation";

/** Same charset/length the profile API enforces for display names (app/api/users/me/route.ts). */
const USERNAME_RE = /^[a-zA-Z0-9_-]{2,30}$/;
/** List slugs are generated as [a-z0-9-] from a name of at most 50 chars, plus a numeric suffix. */
const SLUG_RE = /^[a-z0-9-]{1,64}$/;

const FALLBACK_IMAGE = "/icons/icon-512.png";
const MAX_TITLE_PART = 80;

export function isValidUsernameParam(v: unknown): v is string {
  return typeof v === "string" && USERNAME_RE.test(v);
}

export function isValidSlugParam(v: unknown): v is string {
  return typeof v === "string" && SLUG_RE.test(v);
}

/** Only absolute https image URLs are ever put in a meta tag. */
export function safeImageUrl(v: string | null | undefined): string | null {
  return v && isValidHttpsUrl(v) ? v : null;
}

/** Absolute base for relative metadata URLs, from NEXT_PUBLIC_APP_URL (undefined if unset/invalid). */
export function getMetadataBase(env: string | undefined = process.env.NEXT_PUBLIC_APP_URL): URL | undefined {
  if (!env) return undefined;
  try {
    const url = new URL(env);
    return url.protocol === "https:" || url.protocol === "http:" ? url : undefined;
  } catch {
    return undefined;
  }
}

function clip(text: string): string {
  return text.length > MAX_TITLE_PART ? `${text.slice(0, MAX_TITLE_PART - 1)}…` : text;
}

function build(title: string, description: string, image: string | null, path?: string): Metadata {
  const images = [{ url: image ?? FALLBACK_IMAGE }];
  return {
    title,
    description,
    openGraph: { title, description, type: "website", images, ...(path ? { url: path } : {}) },
    twitter: { card: image ? "summary_large_image" : "summary", title, description, images: images.map((i) => i.url) },
  };
}

/** Everything a not found, private or invalid page shows: no names, counts or hints it exists. */
export function buildGenericMetadata(title: string, description: string): Metadata {
  return {
    title,
    description,
    robots: { index: false, follow: false },
    openGraph: { title, description, type: "website", images: [{ url: FALLBACK_IMAGE }] },
    twitter: { card: "summary", title, description, images: [FALLBACK_IMAGE] },
  };
}

export interface PublicProfileMeta {
  displayName: string;
  avatarUrl: string | null;
  publicListCount: number;
}

export interface PublicListMeta {
  name: string;
  ownerDisplayName: string;
  songCount: number;
  /** Cover of the list's newest song that has one, or the owner's avatar. */
  coverUrl: string | null;
  ownerAvatarUrl: string | null;
}

export interface ProfileMetaStrings {
  title: string;
  description: string;
}

export function buildProfileMetadata(
  profile: PublicProfileMeta,
  strings: ProfileMetaStrings,
  path: string,
): Metadata {
  return build(clip(strings.title), strings.description, safeImageUrl(profile.avatarUrl), path);
}

export function buildListMetadata(list: PublicListMeta, strings: ProfileMetaStrings, path: string): Metadata {
  return build(
    clip(strings.title),
    strings.description,
    safeImageUrl(list.coverUrl) ?? safeImageUrl(list.ownerAvatarUrl),
    path,
  );
}
