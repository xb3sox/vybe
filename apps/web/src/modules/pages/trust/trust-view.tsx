import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import { PageContainer } from "~/modules/common/components/headings";
import { localePath } from "~/modules/experiences/lib/links";

import { CtaBand, StaticHero } from "../components/parts";
import { getFacts } from "../lib/facts";

const TODAY = [
  { key: "verifiedHost", icon: Icons.BadgeCheck },
  { key: "accounts", icon: Icons.ShieldUser },
  { key: "listings", icon: Icons.Eye },
  { key: "payments", icon: Icons.CreditCard },
  { key: "prices", icon: Icons.Wallet },
  { key: "refunds", icon: Icons.Clock },
  { key: "reviews", icon: Icons.Star },
  { key: "reporting", icon: Icons.Flag },
  { key: "meetingPoint", icon: Icons.MapPin },
  { key: "photos", icon: Icons.ImageIcon },
  { key: "bank", icon: Icons.Lock },
] as const;

const NOT_YET = ["hostId", "insurance", "attendance"] as const;
const GUIDELINES = [
  "respect",
  "culture",
  "family",
  "honest",
  "onPlatform",
  "safe",
] as const;
const TIPS = ["a", "b", "c", "d"] as const;

/** Two-column section: the heading holds its place while the list scrolls past it. */
const Split = ({
  id,
  title,
  description,
  children,
}: {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly children: React.ReactNode;
}) => (
  <section
    aria-labelledby={id}
    className="grid gap-x-12 gap-y-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]"
  >
    <div className="flex flex-col gap-1.5 lg:sticky lg:top-28 lg:self-start">
      <h2 id={id} className="type-h2 text-foreground">
        {title}
      </h2>
      {description && (
        <p className="type-body text-muted-foreground text-pretty">
          {description}
        </p>
      )}
    </div>
    {children}
  </section>
);

/** What protects a booking today, and, said just as plainly, what does not exist yet. */
export const TrustView = async ({ locale }: { readonly locale: string }) => {
  const { t } = await getTranslation({ ns: "pages", locale });
  const { values } = getFacts(locale);

  return (
    <>
      <StaticHero
        title={t("trust.title")}
        lead={t("trust.intro")}
        glyphs={["approve", "book", "review", "go"]}
      />
      <PageContainer>
        <Split
          id="trust-today"
          title={t("trust.today.title")}
          description={t("trust.today.description")}
        >
          <ul className="divide-border flex flex-col divide-y border-y">
            {TODAY.map(({ key, icon: Icon }) => (
              <li key={key} className="flex gap-4 py-5">
                <span className="bg-secondary text-foreground grid size-11 shrink-0 place-items-center rounded-full">
                  <Icon aria-hidden className="size-5" />
                </span>
                <div className="flex min-w-0 flex-col gap-1">
                  <h3 className="type-title text-foreground">
                    {t(`trust.today.items.${key}.title`)}
                  </h3>
                  <p className="type-body text-muted-foreground measure text-pretty">
                    {t(`trust.today.items.${key}.body`, values)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </Split>

        <Split
          id="trust-not-yet"
          title={t("trust.notYet.title")}
          description={t("trust.notYet.description")}
        >
          <ul className="border-input grid gap-x-8 gap-y-6 rounded-xl border p-5 sm:grid-cols-2 sm:p-7">
            {NOT_YET.map((key) => (
              <li key={key} className="flex flex-col gap-1">
                <h3 className="type-title text-foreground flex items-start gap-2">
                  <Icons.Info
                    aria-hidden
                    className="text-muted-foreground mt-1 size-4 shrink-0"
                  />
                  {t(`trust.notYet.items.${key}.title`)}
                </h3>
                <p className="type-body text-muted-foreground text-pretty">
                  {t(`trust.notYet.items.${key}.body`)}
                </p>
              </li>
            ))}
          </ul>
        </Split>

        <Split
          id="trust-guidelines"
          title={t("trust.guidelines.title")}
          description={t("trust.guidelines.description")}
        >
          <ul className="flex flex-col gap-4">
            {GUIDELINES.map((key) => (
              <li key={key} className="flex gap-3">
                <Icons.Check
                  aria-hidden
                  className="text-primary mt-1.5 size-4 shrink-0"
                />
                <p className="type-body text-foreground measure text-pretty">
                  {t(`trust.guidelines.items.${key}`)}
                </p>
              </li>
            ))}
          </ul>
        </Split>

        <Split id="trust-tips" title={t("trust.tips.title")}>
          <div className="grid gap-8 sm:grid-cols-2">
            {(["guests", "hosts"] as const).map((group) => (
              <div key={group} className="flex flex-col gap-3">
                <h3 className="type-title text-foreground">
                  {t(`trust.tips.${group}.title`)}
                </h3>
                <ul className="type-body text-muted-foreground flex list-disc flex-col gap-2 ps-5">
                  {TIPS.map((key) => (
                    <li key={key}>{t(`trust.tips.${group}.items.${key}`)}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Split>

        <CtaBand
          id="trust-help"
          title={t("trust.help.title")}
          body={t("trust.help.body")}
          primary={{
            href: localePath(locale, pathsConfig.marketing.contact),
            label: t("trust.help.contact"),
          }}
          secondary={{
            href: localePath(locale, pathsConfig.marketing.help),
            label: t("trust.help.faq"),
          }}
        />
      </PageContainer>
    </>
  );
};
