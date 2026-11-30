/**
 * Client-safe contract of the experiences API (schemas, constants, types).
 * Import as `@workspace/api/lib/experiences`. No database code in here.
 */
export * from "../modules/experiences/schema";
export { CITY_NAMES, getCityLabel } from "../modules/experiences/cities";
export {
  getRestrictedAudiences,
  RESTRICTED_AUDIENCES,
} from "../modules/experiences/audience";
export type { RestrictedAudience } from "../modules/experiences/audience";
