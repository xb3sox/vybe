"use client";

import { pathsConfig } from "~/config/paths";
import { localePath } from "~/modules/experiences/lib/links";

import { ListingWizard } from "./listing-wizard";

import type { ListingData } from "../lib/server";

/** Client entry of the wizard: resolves the localised paths it navigates to. */
export const WizardPage = ({
  listing,
  locale,
}: {
  listing: ListingData | null;
  locale: string;
}) => (
  <ListingWizard
    listing={listing}
    locale={locale}
    listingsHref={localePath(locale, pathsConfig.host.listings.index)}
    editHref={(id) => localePath(locale, pathsConfig.host.listings.edit(id))}
  />
);
