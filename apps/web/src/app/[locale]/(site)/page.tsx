import { appConfig } from "~/config/app";
import { pathsConfig } from "~/config/paths";
import { getLocale, getTranslation } from "~/lib/i18n";
import { absoluteUrl, localePath } from "~/modules/experiences/lib/links";
import { getPageMetadata, JsonLd } from "~/modules/experiences/lib/seo";
import { HomeView } from "~/modules/home/home-view";

import type { Metadata } from "next";

export const generateMetadata = async (props: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> => {
  const { locale } = await props.params;
  const { t } = await getTranslation({ ns: "home", locale });

  return getPageMetadata({
    locale,
    path: pathsConfig.index,
    title: t("seo.title"),
    description: t("seo.description"),
  });
};

export default async function HomePage() {
  const locale = await getLocale();
  const { t } = await getTranslation({ ns: "home", locale });
  const home = absoluteUrl(localePath(locale, pathsConfig.index));
  const search = absoluteUrl(localePath(locale, pathsConfig.experiences.index));

  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "Organization",
              "@id": `${appConfig.url}/#organization`,
              name: appConfig.name,
              url: appConfig.url,
              logo: absoluteUrl("/icons/icon-512.png"),
            },
            {
              "@type": "WebSite",
              "@id": `${home}#website`,
              url: home,
              name: appConfig.name,
              description: t("seo.description"),
              inLanguage: locale,
              publisher: { "@id": `${appConfig.url}/#organization` },
              potentialAction: {
                "@type": "SearchAction",
                target: {
                  "@type": "EntryPoint",
                  urlTemplate: `${search}?q={search_term_string}`,
                },
                "query-input": "required name=search_term_string",
              },
            },
          ],
        }}
      />
      <HomeView locale={locale} />
    </>
  );
}
