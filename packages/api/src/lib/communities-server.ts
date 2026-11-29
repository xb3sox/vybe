/**
 * Server-only data access for the communities feature: server components call these
 * directly (no HTTP hop); the same functions back `/api/communities`.
 * Import as `@workspace/api/lib/communities-server`.
 */
export {
  getCommunityBySlug,
  getCommunityFacets,
  listCommunities,
  listCommunitySlugs,
} from "../modules/communities/browse";
export { getFeed } from "../modules/communities/feed";
export { listMembers } from "../modules/communities/membership";
