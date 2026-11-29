import { notFound } from "next/navigation";

import { getLocale } from "~/lib/i18n";
import { getMetadata } from "~/lib/metadata";
import { getListing } from "~/modules/host/lib/server";
import { WizardPage } from "~/modules/host/wizard/wizard-page";

export const generateMetadata = getMetadata({
  title: "host:wizard.editTitle",
  description: "host:newListing.description",
});

export default async function EditListingPage(props: {
  params: Promise<{ id: string }>;
}) {
  const [{ id }, locale] = await Promise.all([props.params, getLocale()]);
  const listing = await getListing(id);

  /* Not yours or unknown: the API answers 404 either way. */
  if (!listing) notFound();

  return <WizardPage listing={listing} locale={locale} />;
}
