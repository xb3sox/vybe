import { handle } from "@workspace/api/utils";

import { api } from "~/lib/api/server";

/** Public profile, or null for an unknown, suspended or deleted account. */
export const getPublicProfile = (id: string, page: number, locale: string) =>
  handle(api.profile[":id"].$get, { throwOnError: false })({
    param: { id },
    query: { page: String(page), locale: locale === "en" ? "en" : "ar" },
  });

export type PublicProfileData = NonNullable<
  Awaited<ReturnType<typeof getPublicProfile>>
>;
