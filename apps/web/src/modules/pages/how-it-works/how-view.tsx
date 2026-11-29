import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { PageContainer } from "~/modules/common/components/headings";
import { localePath } from "~/modules/experiences/lib/links";

import { CtaBand, Journey, StaticHero } from "../components/parts";
import { getFacts } from "../lib/facts";
import { MoneySection, RefundSection } from "./money";

const GUEST_STEPS = ["discover", "book", "go", "review"] as const;
const HOST_STEPS = ["list", "approve", "host", "paid"] as const;

/** Both journeys, then the money: the fee, the refund rule and payouts with real numbers. */
export const HowItWorksView = async ({
  locale,
}: {
  readonly locale: string;
}) => {
  const { t } = await getTranslation({ ns: "pages", locale });
  const facts = getFacts(locale);

  return (
    <>
      <StaticHero
        title={t("howItWorks.title")}
        lead={t("howItWorks.intro")}
        glyphs={["discover", "book", "go", "paid"]}
      />
      <PageContainer>
        <Journey
          id="guests"
          locale={locale}
          title={t("howItWorks.guests.title")}
          description={t("howItWorks.guests.description")}
          steps={GUEST_STEPS.map((key) => ({
            glyph: key,
            title: t(`howItWorks.guests.steps.${key}.title`),
            body: t(`howItWorks.guests.steps.${key}.body`, facts.values),
          }))}
        />
        <Journey
          id="hosts"
          locale={locale}
          title={t("howItWorks.hosts.title")}
          description={t("howItWorks.hosts.description")}
          steps={HOST_STEPS.map((key) => ({
            glyph: key,
            title: t(`howItWorks.hosts.steps.${key}.title`),
            body: t(`howItWorks.hosts.steps.${key}.body`, facts.values),
          }))}
        />
        <MoneySection t={t} facts={facts} />
        <RefundSection t={t} facts={facts} locale={locale} />
        <CtaBand
          id="how-cta"
          title={t("howItWorks.cta.title")}
          body={t("howItWorks.cta.body")}
          primary={{
            href: localePath(locale, pathsConfig.experiences.index),
            label: t("howItWorks.cta.browse"),
          }}
          secondary={{
            href: localePath(locale, pathsConfig.marketing.becomeAHost),
            label: t("howItWorks.cta.host"),
          }}
        />
      </PageContainer>
    </>
  );
};
