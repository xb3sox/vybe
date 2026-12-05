import { notFound } from "next/navigation";

import { pathsConfig } from "~/config/paths";
import { getLocale, getTranslation } from "~/lib/i18n";
import { ExperienceView } from "~/modules/experiences/detail/experience-view";
import { getExperience, getSimilar } from "~/modules/experiences/lib/data";
import {
  absoluteUrl,
  getExperienceImageUrl,
} from "~/modules/experiences/lib/links";
import { getPageMetadata, toDescription } from "~/modules/experiences/lib/seo";
import {
  INVITE_SLOT_PARAM,
  readInvitedSlot,
} from "~/modules/experiences/lib/share";

import type { Metadata } from "next";

interface ExperiencePageProps {
  params: Promise<{ locale: string; slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export const generateMetadata = async (
  props: ExperiencePageProps,
): Promise<Metadata> => {
  const { locale, slug } = await props.params;
  const experience = await getExperience(slug, locale);

  if (!experience) {
    const { t } = await getTranslation({ ns: "experiences", locale });

    return {
      title: t("detail.notFound.title"),
      robots: { index: false, follow: false },
    };
  }

  const cover = experience.images[0];

  return getPageMetadata({
    locale,
    path: pathsConfig.experiences.experience(experience.slug),
    title: `${experience.title} · ${experience.cityLabel}`,
    description: toDescription(
      [experience.tagline, experience.description].filter(Boolean).join(". "),
    ),
    image: cover ? absoluteUrl(getExperienceImageUrl(cover)) : undefined,
  });
};

export default async function ExperiencePage(props: ExperiencePageProps) {
  const [locale, { slug }, searchParams] = await Promise.all([
    getLocale(),
    props.params,
    props.searchParams,
  ]);
  const invitedSlotId = readInvitedSlot(searchParams[INVITE_SLOT_PARAM]);
  const [experience, similar] = await Promise.all([
    getExperience(slug, locale, invitedSlotId),
    getSimilar(slug, locale),
  ]);

  if (!experience) notFound();

  return (
    <ExperienceView
      experience={experience}
      similar={similar}
      locale={locale}
      invitedSlotId={invitedSlotId}
    />
  );
}
