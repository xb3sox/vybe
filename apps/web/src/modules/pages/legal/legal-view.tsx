import { MDXContent } from "@content-collections/mdx/react";

import { CollectionType, getContentItems } from "@workspace/cms";
import { formatDate } from "@workspace/i18n";
import { Icons } from "@workspace/ui-web/icons";

import { pathsConfig } from "~/config/paths";
import { getTranslation } from "~/lib/i18n";
import {
  PageContainer,
  PageHeader,
} from "~/modules/common/components/headings";
import { TurboLink } from "~/modules/common/turbo-link";
import { localePath } from "~/modules/experiences/lib/links";

import { ConsentReset } from "../consent/consent-reset";
import { getHeadings, getNodeText, toAnchor } from "./headings";

interface LegalItem {
  readonly slug: string;
  readonly title: string;
  readonly description: string;
  readonly content: string;
  readonly mdx: string;
  readonly lastModifiedAt: string;
}

interface WithChildren {
  readonly children?: React.ReactNode;
}

const COOKIE_SLUG = "cookie-policy";

/** A legal draft: the draft banner first, then contents, the text and the other policies. */
export const LegalView = async ({
  item,
  locale,
}: {
  readonly item: LegalItem;
  readonly locale: string;
}) => {
  const { t } = await getTranslation({ ns: "pages", locale });
  const headings = getHeadings(item.content);
  const others = getContentItems({
    collection: CollectionType.LEGAL,
    locale,
  }).items.filter((other) => other.slug !== item.slug);

  return (
    <PageContainer>
      <div
        role="note"
        className="border-warning bg-card flex gap-3 rounded-xl border p-4 sm:p-5"
      >
        <Icons.TriangleAlert
          aria-hidden
          className="text-warning mt-0.5 size-5 shrink-0"
        />
        <div className="flex flex-col gap-1">
          <p className="type-title text-foreground">{t("legal.draft.title")}</p>
          <p className="type-small text-muted-foreground measure text-pretty">
            {t("legal.draft.body")}
          </p>
        </div>
      </div>

      <PageHeader
        title={item.title}
        description={item.description}
        after={
          <p className="type-small text-muted-foreground">
            {t("legal.updated", {
              date: formatDate(item.lastModifiedAt, {
                locale,
                dateStyle: "long",
              }),
            })}
          </p>
        }
      />

      <div className="grid items-start gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]">
        <nav
          aria-labelledby="legal-toc"
          className="bg-card rounded-xl border p-5 lg:sticky lg:top-28"
        >
          <h2 id="legal-toc" className="type-title text-foreground pb-3">
            {t("legal.toc")}
          </h2>
          <ol className="flex flex-col">
            {headings.map((heading) => (
              <li key={heading.id}>
                <a
                  href={`#${heading.id}`}
                  className="type-small text-muted-foreground hover:text-foreground flex min-h-10 items-center py-1.5 underline-offset-4 hover:underline"
                >
                  {heading.text}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        <div className="flex min-w-0 flex-col gap-8">
          <article className="typeset typeset-prose w-full max-w-[68ch] min-w-0 [--typeset-font-heading:var(--font-heading-stack)]">
            <MDXContent
              code={item.mdx}
              components={{
                h2: ({ children }: WithChildren) => (
                  <h2
                    id={toAnchor(getNodeText(children))}
                    className="scroll-mt-28"
                  >
                    {children}
                  </h2>
                ),
                a: ({
                  href = "",
                  children,
                }: WithChildren & { href?: string }) =>
                  href.startsWith("/") ? (
                    <TurboLink href={localePath(locale, href)}>
                      {children}
                    </TurboLink>
                  ) : (
                    <a href={href} rel="noopener noreferrer">
                      {children}
                    </a>
                  ),
                table: ({ children }: WithChildren) => (
                  <div className="overflow-x-auto">
                    <table>{children}</table>
                  </div>
                ),
              }}
            />
          </article>
          {item.slug === COOKIE_SLUG && (
            <div>
              <ConsentReset />
            </div>
          )}
        </div>
      </div>

      <section
        aria-labelledby="legal-others"
        className="border-border/70 flex flex-col gap-5 border-t pt-8"
      >
        <h2 id="legal-others" className="type-h3 text-foreground">
          {t("legal.others")}
        </h2>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {others.map((other) => (
            <li key={other.slug}>
              <TurboLink
                href={localePath(
                  locale,
                  pathsConfig.marketing.legal(other.slug),
                )}
                className="bg-card hover:bg-accent hover:text-accent-foreground type-body text-foreground flex min-h-14 items-center justify-between gap-3 rounded-xl border px-4 py-3 font-medium transition-colors duration-150"
              >
                {other.title}
                <Icons.ArrowRight
                  aria-hidden
                  className="size-4 shrink-0 rtl:rotate-180"
                />
              </TurboLink>
            </li>
          ))}
        </ul>
        <p className="type-body text-muted-foreground">
          {t("legal.questions")}{" "}
          <TurboLink
            href={localePath(locale, pathsConfig.marketing.contact)}
            className="text-primary font-medium underline underline-offset-4 hover:no-underline"
          >
            {t("legal.contact")}
          </TurboLink>
        </p>
      </section>
    </PageContainer>
  );
};
