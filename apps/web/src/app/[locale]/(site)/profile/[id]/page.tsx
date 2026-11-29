import { notFound } from "next/navigation";

import { getSession } from "~/lib/auth/server";
import { getLocale, getTranslation } from "~/lib/i18n";
import { getPublicProfile } from "~/modules/profile/lib/server";
import { ProfileView } from "~/modules/profile/profile-view";

import type { Metadata } from "next";

interface ProfilePageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const toPage = (value: string | string[] | undefined) => {
  const page = Number(Array.isArray(value) ? value[0] : value);

  return Number.isInteger(page) && page > 0 ? page : 1;
};

export const generateMetadata = async (
  props: ProfilePageProps,
): Promise<Metadata> => {
  const [{ id }, locale] = await Promise.all([props.params, getLocale()]);
  const profile = await getPublicProfile(id, 1, locale);
  const { t } = await getTranslation({ ns: "profile", locale });

  if (!profile) return { robots: { index: false, follow: false } };

  const name = profile.name || t("public.anonymous");

  return {
    title: name,
    description: profile.bio ?? t("public.metaDescription", { name }),
    /* Profiles are for people we are dealing with, not for search engines. */
    robots: { index: false, follow: true },
  };
};

export default async function ProfilePage(props: ProfilePageProps) {
  const [{ id }, query, locale, session] = await Promise.all([
    props.params,
    props.searchParams,
    getLocale(),
    getSession(),
  ]);
  const profile = await getPublicProfile(id, toPage(query.page), locale);

  if (!profile) notFound();

  return (
    <ProfileView
      profile={profile}
      locale={locale}
      viewerId={session?.user.id ?? null}
    />
  );
}
