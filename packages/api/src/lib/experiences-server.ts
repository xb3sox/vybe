/**
 * Server-only data access for the experiences feature: server components call
 * these directly (no HTTP hop). The same functions back `/api/experiences`.
 * Import as `@workspace/api/lib/experiences-server`.
 */
export {
  getFacets,
  listExperiences,
  listPublicSlugs,
} from "../modules/experiences/queries";
export {
  getExperienceBySlug,
  getMeetingPointForBooking,
  getReviews,
  getSimilarExperiences,
  getSlots,
} from "../modules/experiences/detail";
