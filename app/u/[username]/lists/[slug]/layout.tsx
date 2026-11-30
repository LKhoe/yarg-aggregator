import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import {
  buildGenericMetadata,
  buildListMetadata,
  isValidSlugParam,
  isValidUsernameParam,
} from "@/lib/public-metadata";
import { getPublicListMeta } from "@/lib/services/public-pages";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ username: string; slug: string }>;
}): Promise<Metadata> {
  const { username, slug } = await params;
  const t = await getTranslations();
  // Private lists, unknown users and unknown slugs all get this same answer.
  const generic = () =>
    buildGenericMetadata(t("profile.metaNotFoundTitle"), t("profile.metaNotFoundDescription"));

  if (!isValidUsernameParam(username) || !isValidSlugParam(slug)) return generic();

  try {
    const list = await getPublicListMeta(username, slug);
    if (!list) return generic();
    const name = list.ownerDisplayName;
    return buildListMetadata(
      list,
      {
        title: t("lists.metaListTitle", { list: list.name, name }),
        description: t("lists.metaListDescription", { name, count: list.songCount }),
      },
      `/u/${encodeURIComponent(name)}/lists/${encodeURIComponent(slug)}`,
    );
  } catch (error) {
    console.error("Error building list metadata:", error);
    return generic();
  }
}

export default function PublicListLayout({ children }: { children: React.ReactNode }) {
  return children;
}
