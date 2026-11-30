import { AudienceTag } from "@workspace/shared/constants";

/**
 * Audiences that limit who may attend. The guest confirms them at checkout,
 * and the API refuses a booking whose confirmation does not cover the
 * listing's CURRENT restrictions (#82). FAMILIES means family-friendly: no
 * confirmation.
 */
export const RESTRICTED_AUDIENCES = [
  AudienceTag.WOMEN_ONLY,
  AudienceTag.MEN_ONLY,
] as const;
export type RestrictedAudience = (typeof RESTRICTED_AUDIENCES)[number];

/** The listing's restrictions, in a stable order. */
export const getRestrictedAudiences = (audience: readonly string[]) =>
  RESTRICTED_AUDIENCES.filter((tag) => audience.includes(tag));

/** True when every restriction on the listing was confirmed by the guest. */
export const isAudienceAcknowledged = (
  audience: readonly string[],
  acknowledged: readonly string[] = [],
) =>
  getRestrictedAudiences(audience).every((tag) => acknowledged.includes(tag));
