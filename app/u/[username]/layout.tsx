import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import {
  buildGenericMetadata,
  buildProfileMetadata,
  isValidUsernameParam,
} from "@/lib/public-metadata";
import { getPublicProfileMeta } from "@/lib/services/public-pages";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ username: string }>;
}): Promise<Metadata> {
  const { username } = await params;
  const t = await getTranslations();
  const generic = () =>
    buildGenericMetadata(t("profile.metaNotFoundTitle"), t("profile.metaNotFoundDescription"));

  if (!isValidUsernameParam(username)) return generic();

  try {
    const profile = await getPublicProfileMeta(username);
    if (!profile) return generic();
    const name = profile.displayName;
    return buildProfileMetadata(
      profile,
      {
        title: t("profile.metaProfileTitle", { name }),
        description: t("profile.metaProfileDescription", { name, count: profile.publicListCount }),
      },
      `/u/${encodeURIComponent(name)}`,
    );
  } catch (error) {
    console.error("Error building profile metadata:", error);
    return generic();
  }
}

export default function ProfileLayout({ children }: { children: React.ReactNode }) {
  return children;
}
