import { formatNumber } from "@workspace/i18n";
import {
  BPS_DENOMINATOR,
  HOST_SHARE_BPS,
  SERVICE_FEE_BPS,
  UserRole,
} from "@workspace/shared/constants";
import { buttonVariants } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import {
  PageContainer,
  PageHeader,
  SectionHeading,
} from "~/modules/common/components/headings";
import { TurboLink } from "~/modules/common/turbo-link";
import { localePath } from "~/modules/experiences/lib/links";

import { Panel } from "../lib/fields";
import { BecomeForm } from "./become-form";
import { EarningsCalculator } from "./earnings-calculator";

interface Viewer {
  readonly name: string;
  readonly role: string;
  readonly emailVerified: boolean;
  readonly hostRevokedByAdmin: boolean;
}

const START_ID = "start";

/** The next step for whoever is looking: sign in, verify, fill the form, or open the dashboard. */
const StartStep = async ({
  viewer,
  locale,
}: {
  viewer: Viewer | null;
  locale: string;
}) => {
  const { t } = await getTranslation({ ns: "host", locale });
  const link = (href: string, label: string, isPrimary = true) => (
    <TurboLink
      href={localePath(locale, href)}
      className={buttonVariants({
        variant: isPrimary ? "default" : "outline",
        size: "lg",
        className: "min-h-12",
      })}
    >
      {label}
    </TurboLink>
  );

  if (!viewer) {
    return (
      <Panel>
        <p className="type-body text-muted-foreground">
          {t("become.start.signedOut")}
        </p>
        <div className="flex flex-wrap gap-3">
          {link(pathsConfig.auth.register, t("become.start.register"))}
          {link(pathsConfig.auth.login, t("become.start.login"), false)}
        </div>
      </Panel>
    );
  }
  if (viewer.role !== UserRole.GUEST) {
    return (
      <Panel>
        <p className="type-body text-muted-foreground">
          {t("become.start.alreadyHost")}
        </p>
        <div>
          {link(pathsConfig.host.index, t("become.start.openDashboard"))}
        </div>
      </Panel>
    );
  }
  if (viewer.hostRevokedByAdmin) {
    return (
      <Panel>
        <p className="type-body text-foreground">{t("become.start.revoked")}</p>
        <div>
          {link(
            pathsConfig.marketing.contact,
            t("become.start.contact"),
            false,
          )}
        </div>
      </Panel>
    );
  }
  if (!viewer.emailVerified) {
    return (
      <Panel>
        <p className="type-body text-foreground">
          {t("become.start.unverified")}
        </p>
        <div>
          {link(
            pathsConfig.account.index,
            t("become.start.openAccount"),
            false,
          )}
        </div>
      </Panel>
    );
  }

  return (
    <Panel>
      <BecomeForm
        locale={locale}
        defaultName={viewer.name}
        nextHref={localePath(locale, pathsConfig.host.listings.new)}
      />
    </Panel>
  );
};

export const BecomeView = async ({
  viewer,
  locale,
}: {
  viewer: Viewer | null;
  locale: string;
}) => {
  const { t } = await getTranslation({ ns: "host", locale });
  const percent = (bps: number) =>
    formatNumber(bps / BPS_DENOMINATOR, { locale, style: "percent" });
  const hostFee = percent(BPS_DENOMINATOR - HOST_SHARE_BPS);

  const facts = [
    { icon: Icons.Wallet, key: "fee", values: { percent: hostFee } },
    { icon: Icons.CalendarDays, key: "control", values: {} },
    { icon: Icons.HandCoins, key: "payout", values: {} },
    { icon: Icons.BadgeCheck, key: "review", values: {} },
  ] as const;
  const steps = ["profile", "listing", "sessions"] as const;

  return (
    <PageContainer>
      <PageHeader
        title={t("become.hero.title")}
        description={t("become.hero.lead", { percent: hostFee })}
        actions={
          <a
            href={`#${START_ID}`}
            className={buttonVariants({ size: "lg", className: "min-h-12" })}
          >
            {t("become.hero.cta")}
          </a>
        }
      />

      <section className="flex flex-col gap-6" aria-labelledby="become-calc">
        <SectionHeading
          headingId="become-calc"
          title={t("become.calc.title")}
          description={t("become.calc.description")}
        />
        <EarningsCalculator locale={locale} />
      </section>

      <section className="flex flex-col gap-6" aria-labelledby="become-facts">
        <SectionHeading
          headingId="become-facts"
          title={t("become.facts.title")}
        />
        <ul className="grid gap-4 sm:grid-cols-2">
          {facts.map(({ icon: Icon, key, values }) => (
            <li key={key} className="bg-card flex gap-4 rounded-xl border p-5">
              <span className="bg-accent text-accent-foreground grid size-11 shrink-0 place-items-center rounded-full">
                <Icon aria-hidden className="size-5" />
              </span>
              <div className="flex flex-col gap-1">
                <h3 className="type-title text-foreground">
                  {t(`become.facts.${key}.title`, values)}
                </h3>
                <p className="type-body text-muted-foreground text-pretty">
                  {t(`become.facts.${key}.body`, {
                    ...values,
                    guestFee: percent(SERVICE_FEE_BPS),
                  })}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-6" aria-labelledby="become-steps">
        <SectionHeading
          headingId="become-steps"
          title={t("become.steps.title")}
        />
        <ol className="grid gap-4 md:grid-cols-3">
          {steps.map((step, index) => (
            <li key={step} className="flex gap-4 md:flex-col">
              <span className="font-heading type-numeric bg-secondary text-secondary-foreground grid size-10 shrink-0 place-items-center rounded-full font-semibold">
                {formatNumber(index + 1, { locale })}
              </span>
              <div className="flex flex-col gap-1">
                <h3 className="type-title text-foreground">
                  {t(`become.steps.${step}.title`)}
                </h3>
                <p className="type-body text-muted-foreground text-pretty">
                  {t(`become.steps.${step}.body`)}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section
        id={START_ID}
        className="flex scroll-mt-24 flex-col gap-6"
        aria-labelledby="become-start"
      >
        <SectionHeading
          headingId="become-start"
          title={t("become.start.title")}
          description={t("become.start.description")}
        />
        <div className="w-full max-w-2xl">
          <StartStep viewer={viewer} locale={locale} />
        </div>
      </section>
    </PageContainer>
  );
};
