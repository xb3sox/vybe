import { pathsConfig } from "~/config/paths";
import { getLocale } from "~/lib/i18n";
import { ContactView } from "~/modules/pages/contact/contact-view";
import { getStaticMetadata } from "~/modules/pages/lib/metadata";

export const generateMetadata = getStaticMetadata(
  "contact",
  pathsConfig.marketing.contact,
);

export default async function ContactPage() {
  return <ContactView locale={await getLocale()} />;
}
