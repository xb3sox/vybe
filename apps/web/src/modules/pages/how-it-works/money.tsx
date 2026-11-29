import { cn } from "@workspace/ui";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { TurboLink } from "~/modules/common/turbo-link";
import { localePath } from "~/modules/experiences/lib/links";

import type { Facts } from "../lib/facts";
import type { TFunction } from "@workspace/i18n";

interface Props {
  readonly t: TFunction<"pages">;
  readonly facts: Facts;
  readonly locale: string;
}

interface Row {
  readonly label: string;
  readonly value: string;
  readonly strong?: boolean;
  readonly quiet?: boolean;
}

const Receipt = ({
  title,
  rows,
}: {
  readonly title: string;
  readonly rows: readonly Row[];
}) => (
  <div className="bg-card flex flex-col gap-4 rounded-xl border p-5 sm:p-6">
    <h3 className="type-title text-foreground">{title}</h3>
    <dl className="flex flex-col">
      {rows.map((row) => (
        <div
          key={row.label}
          className={cn(
            "flex items-baseline justify-between gap-4 py-2.5",
            row.strong && "border-border mt-1 border-t pt-3.5",
          )}
        >
          <dt
            className={cn(
              "type-body",
              row.strong ? "text-foreground font-semibold" : "text-foreground",
              row.quiet && "type-small text-muted-foreground",
            )}
          >
            {row.label}
          </dt>
          <dd
            className={cn(
              "type-numeric shrink-0",
              row.strong
                ? "type-h3 text-foreground"
                : "type-body text-foreground",
              row.quiet && "type-small text-muted-foreground",
            )}
          >
            {row.value}
          </dd>
        </div>
      ))}
    </dl>
  </div>
);

/** One worked example, computed by the checkout's own pricing functions. */
export const MoneySection = ({ t, facts }: Omit<Props, "locale">) => {
  const { values, example } = facts;

  return (
    <section
      id="money"
      aria-labelledby="money-title"
      className="flex scroll-mt-24 flex-col gap-8"
    >
      <div className="flex flex-col gap-1.5">
        <h2 id="money-title" className="type-h2 text-foreground">
          {t("howItWorks.money.title")}
        </h2>
        <p className="type-body text-muted-foreground measure text-pretty">
          {t("howItWorks.money.description")}
        </p>
      </div>
      <div className="flex flex-col gap-4">
        <p className="type-small text-muted-foreground">
          {t("howItWorks.money.example", values)}
        </p>
        <div className="grid gap-4 lg:grid-cols-2 lg:gap-6">
          <Receipt
            title={t("howItWorks.money.guestSide")}
            rows={[
              {
                label: t("howItWorks.money.rows.subtotal", values),
                value: example.subtotal,
              },
              {
                label: t("howItWorks.money.rows.fee", values),
                value: example.fee,
              },
              {
                label: t("howItWorks.money.rows.total"),
                value: example.total,
                strong: true,
              },
              {
                label: t("howItWorks.money.rows.vat", values),
                value: example.vat,
                quiet: true,
              },
            ]}
          />
          <Receipt
            title={t("howItWorks.money.hostSide")}
            rows={[
              {
                label: t("howItWorks.money.rows.subtotal", values),
                value: example.subtotal,
              },
              {
                label: t("howItWorks.money.rows.hostFee", values),
                value: `−${example.hostFee}`,
              },
              {
                label: t("howItWorks.money.rows.hostGets"),
                value: example.hostGets,
                strong: true,
              },
            ]}
          />
        </div>
      </div>
      <p className="type-body text-muted-foreground measure text-pretty">
        {t("howItWorks.money.note", values)}
      </p>
    </section>
  );
};

const TIERS = [
  { key: "full", amount: "refundFull", surface: "bg-accent" },
  { key: "half", amount: "refundHalf", surface: "bg-secondary" },
  { key: "none", amount: "refundNone", surface: "bg-background" },
] as const;

/** The refund rule as three windows on one line of time, with the example's amounts. */
export const RefundSection = ({ t, facts, locale }: Props) => {
  const { values, example } = facts;

  return (
    <section
      id="refunds"
      aria-labelledby="refunds-title"
      className="flex scroll-mt-24 flex-col gap-8"
    >
      <div className="flex flex-col gap-1.5">
        <h2 id="refunds-title" className="type-h2 text-foreground">
          {t("howItWorks.refunds.title")}
        </h2>
        <p className="type-body text-muted-foreground measure text-pretty">
          {t("howItWorks.refunds.description")}
        </p>
      </div>
      <ol className="grid overflow-hidden rounded-xl border md:grid-cols-3">
        {TIERS.map((tier) => (
          <li
            key={tier.key}
            className={cn(
              "border-border flex flex-col gap-3 border-b p-5 last:border-b-0 sm:p-6 md:border-e md:border-b-0 md:last:border-e-0",
              tier.surface,
            )}
          >
            <h3 className="type-title text-foreground">
              {t(`howItWorks.refunds.tiers.${tier.key}.when`, values)}
            </h3>
            <p className="type-body text-muted-foreground text-pretty">
              {t(`howItWorks.refunds.tiers.${tier.key}.what`)}
            </p>
            <p className="mt-auto flex flex-col gap-0.5 pt-2">
              <span className="type-caption text-muted-foreground">
                {t("howItWorks.refunds.exampleLabel")}
              </span>
              <span className="type-h3 type-numeric text-foreground">
                {example[tier.amount]}
              </span>
            </p>
          </li>
        ))}
      </ol>
      <ul className="type-body text-muted-foreground measure flex flex-col gap-2 text-pretty">
        <li>{t("howItWorks.refunds.hostCancel")}</li>
        <li>{t("howItWorks.refunds.amend")}</li>
        <li>{t("howItWorks.refunds.method")}</li>
      </ul>
      <TurboLink
        href={localePath(locale, pathsConfig.marketing.legal("refund-policy"))}
        className="type-body text-primary inline-flex min-h-11 w-fit items-center gap-1.5 font-medium underline-offset-4 hover:underline"
      >
        {t("howItWorks.refunds.policy")}
        <Icons.ArrowRight aria-hidden className="size-4 rtl:rotate-180" />
      </TurboLink>
    </section>
  );
};
