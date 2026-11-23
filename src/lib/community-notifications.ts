// ---------- [B-4/R41] community RETURN loop (pure logic) ----------
//
// The community post fanout (api/communities/[id]/posts/route.ts POST) needs
// its link/copy/dedupe decisions as pure functions, so they live here —
// importable by the test suite WITHOUT the "server-only" guard the api layer
// carries (the same split the R33 reminder module established; jobs.ts owns
// every db call there, the posts route owns every db call here).
//
// Design: one COMMUNITY notification per member per community WHILE the
// member's last one is still unread — the unread row IS the throttle. A
// member who reads the bell re-arms the channel for the next post; a member
// who never opens it accumulates no flood. The link pins the community
// (route target), so mark-by-type and the dedupe predicate key on the same
// entity the row is about (the R33 isomorph: link pinned the booking).

export const COMMUNITY_TYPE = "COMMUNITY" as const;

/** Bell rows route back into the Communities SPA view; pins WHICH community. */
export function communityNotificationLink(communityId: string): string {
  return `/communities/${communityId}`;
}

/**
 * Shared scan base for the unread-dedupe: type + link + read:false. The
 * single-user predicate and the fanout's batched findMany both spread this,
 * so the key can never drift between the tested helper and the live route.
 */
export function communityUnreadScanBase(communityId: string) {
  return {
    type: COMMUNITY_TYPE,
    link: communityNotificationLink(communityId),
    read: false,
  };
}

/**
 * Dedupe predicate for the fanout: a member is already notified iff an
 * UNREAD COMMUNITY row matches (userId, type, link). Once they read it the
 * channel re-arms. Check-then-create is race-safe-enough here: the POST
 * handler is a single request path and SQLite's single writer serializes
 * writes; worst case a concurrent double-post yields two rows (benign —
 * unlike a double refund, each row reads independently and mark-all or
 * mark-by-type clears the set in one pass).
 */
export function communityUnreadDedupeWhere(args: {
  userId: string;
  communityId: string;
}) {
  return { userId: args.userId, ...communityUnreadScanBase(args.communityId) };
}

/** Full notification row for one recipient (the route createMany's it verbatim). */
export function buildCommunityPostNotification(args: {
  userId: string;
  communityId: string;
  communityName: string;
  authorName: string;
  postBody: string;
}) {
  return {
    userId: args.userId,
    type: COMMUNITY_TYPE,
    // community name in the title keeps rows self-describing in the bell
    title: `New post in ${args.communityName}`,
    // same preview convention as MESSAGE rows (conversations route: 100-char
    // slice, em-dash-free plain body) — no relative-time claims
    body: `${args.authorName}: ${args.postBody.slice(0, 100)}`,
    link: communityNotificationLink(args.communityId),
  };
}
