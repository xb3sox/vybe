# Notifications (and the engagement slice)

Owner: Engagement slice (`reviews`, `wishlist`, `notifications`, `profile`, `reports`).

## Writing a notification from another slice

```ts
import { notify } from "../notifications/notify";

await db.transaction(async (tx) => {
  // ...the change you are announcing...
  await notify(tx, {
    userId,
    type: NotificationType.BOOKING_CONFIRMED,
    data: { bookingId, code, titleAr, titleEn },
    link: `/trips/${bookingId}`, // in-app path only (checked)
  });
});
```

- Always inside the same transaction as the change it announces.
- **Never store rendered text.** Store facts. The web app renders `type` + `data` in Arabic or
  English (`apps/web/src/modules/notifications/lib/describe.ts`, copy in `notifications.json`).
- `data.titleAr` / `data.titleEn` are used for `{{title}}`; `data.code`, `data.rating`,
  `data.amountHalalas` + `data.currency` and `data.reason` are rendered when present.
- `data.event` picks a more specific message than the type. Known events:
  `review.received`, `review.reply`, `listing.approve|reject|suspend|restore`,
  `payout.paid|rejected`, `report.warn`, `content.hidden|restored`, `report.resolved|dismissed`,
  `post.like` (collapsed: one unread notice per post, `data.count` = likes so far), `post.comment`,
  `post.removed` (community owner took a post down); all three are `COMMUNITY` type and carry
  `data.postId`, `data.communityId` and the community name as `titleAr` / `titleEn`.
  An unknown event falls back to the type's generic message, so adding one never breaks the UI;
  add copy in both languages (`events.<event with . replaced by _>`) to make it specific.
- `COMPLETION` links get `#review` appended so the guest lands on the review form.

## Routes (`/api/notifications`, signed-in, own data only)

`GET /` (`page`, `pageSize`, `unread`) · `GET /unread-count` · `POST /:id/read` · `POST /read-all`.
Another user's id is a 404.

## Related routes

- `/api/reviews`: `POST /` · `PATCH /:id` (24h edit window) · `POST /:id/reply` (host, once) ·
  `GET /booking/:bookingId` (state for the trip page) · `GET /host` (host inbox).
  Reviews: completed booking only, once per booking, within 30 days; the listing row is locked
  `FOR UPDATE` before any review write, then the aggregate is recomputed from visible reviews
  (same lock order as moderation).
- `/api/wishlist`: `GET /` · `GET /ids` · `PUT|DELETE /:experienceId` (idempotent).
- `/api/reports`: `POST /` (one OPEN report per reporter + target, 10 per rolling 24h).
- `/api/profile`: `GET /:id` (public, PII-free) · `GET|PATCH /me`.
