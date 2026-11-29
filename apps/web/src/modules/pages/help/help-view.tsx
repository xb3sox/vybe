import { buttonVariants } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import {
  PageContainer,
  PageHeader,
} from "~/modules/common/components/headings";
import { TurboLink } from "~/modules/common/turbo-link";
import { localePath } from "~/modules/experiences/lib/links";
import { JsonLd } from "~/modules/experiences/lib/seo";

import { getFacts } from "../lib/facts";
import { FAQ_GROUPS, foldText } from "./faq";
import { FaqFilter } from "./faq-filter";

/** Searchable questions, grouped. Native `details` gives the accordion its semantics for free. */
export const HelpView = async ({ locale }: { readonly locale: string }) => {
  const { t } = await getTranslation({ ns: "help", locale });
  const { values } = getFacts(locale);

  const groups = FAQ_GROUPS.map((group) => ({
    key: group.key,
    title: t(`groups.${group.key}.title`),
    items: group.items.map((item) => ({
      key: item,
      /* Item keys differ per group; i18n parity (lint:i18n) guards the lookup. */
      question: t(`groups.${group.key}.items.${item}.q` as "title"),
      answer: t(`groups.${group.key}.items.${item}.a` as "title", values),
    })),
  }));

  return (
    <PageContainer>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "FAQPage",
          inLanguage: locale,
          mainEntity: groups.flatMap((group) =>
            group.items.map((item) => ({
              "@type": "Question",
              name: item.question,
              acceptedAnswer: { "@type": "Answer", text: item.answer },
            })),
          ),
        }}
      />
      <PageHeader
        title={t("title")}
        description={t("intro")}
        after={
          <nav aria-label={t("nav")}>
            <ul className="-mx-4 flex [scrollbar-width:none] gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0 [&::-webkit-scrollbar]:hidden">
              {groups.map((group) => (
                <li key={group.key} className="shrink-0">
                  <a
                    href={`#help-${group.key}`}
                    className="bg-card text-foreground hover:bg-accent hover:text-accent-foreground type-small flex h-11 items-center rounded-full border px-4 font-medium whitespace-nowrap transition-colors duration-150"
                  >
                    {group.title}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        }
      />

      <FaqFilter
        labels={{
          label: t("search.label"),
          placeholder: t("search.placeholder"),
          count: t("search.count", { count: "{count}" }),
          empty: t("search.empty"),
          clear: t("search.clear"),
        }}
      >
        {groups.map((group) => (
          <section
            key={group.key}
            id={`help-${group.key}`}
            data-faq-group
            aria-labelledby={`help-${group.key}-title`}
            className="grid scroll-mt-24 gap-x-12 gap-y-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2.4fr)]"
          >
            <h2
              id={`help-${group.key}-title`}
              className="type-h2 text-foreground lg:sticky lg:top-28 lg:self-start"
            >
              {group.title}
            </h2>
            <div className="divide-border flex flex-col divide-y border-y">
              {group.items.map((item) => (
                <details
                  key={item.key}
                  data-faq={foldText(`${item.question} ${item.answer}`)}
                  className="group"
                >
                  <summary className="hover:text-primary flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 transition-colors duration-150 [&::-webkit-details-marker]:hidden">
                    <h3 className="type-title text-start">{item.question}</h3>
                    <Icons.Plus
                      aria-hidden
                      className="text-muted-foreground size-5 shrink-0 transition-transform duration-200 group-open:rotate-45 motion-reduce:transition-none"
                    />
                  </summary>
                  <p className="type-body text-muted-foreground measure pb-5 text-pretty">
                    {item.answer}
                  </p>
                </details>
              ))}
            </div>
          </section>
        ))}
      </FaqFilter>

      <section
        aria-labelledby="help-more"
        className="bg-secondary flex flex-col items-start gap-5 rounded-xl p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8"
      >
        <div className="flex flex-col gap-1">
          <h2 id="help-more" className="type-h3 text-foreground">
            {t("more.title")}
          </h2>
          <p className="type-body text-muted-foreground">{t("more.body")}</p>
        </div>
        <TurboLink
          href={localePath(locale, pathsConfig.marketing.contact)}
          className={buttonVariants({
            size: "lg",
            className: "h-12 shrink-0 rounded-lg px-6",
          })}
        >
          {t("more.cta")}
        </TurboLink>
      </section>
    </PageContainer>
  );
};
