/**
 * A plain WhatsApp share link (no SDK): opens WhatsApp, or WhatsApp Web, with
 * the localized message and the public URL, which WhatsApp turns into a preview.
 */
export const whatsAppShareUrl = (text: string, url: string) =>
  `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`;

/** Query param on a listing URL that preselects a session (#81). */
export const INVITE_SLOT_PARAM = "slot";

/**
 * Invite link (#81): the public listing URL with the session preselected, so a
 * friend lands on the same date and time. Only the public slot id is added,
 * never the booking, its code or the guest.
 */
export const inviteUrl = (listingUrl: string, slotId: string) => {
  const url = new URL(listingUrl);
  url.searchParams.set(INVITE_SLOT_PARAM, slotId);

  return url.toString();
};

/** The invited slot id from page search params, if it looks like one. */
export const readInvitedSlot = (
  value: string | string[] | undefined,
): string | undefined => {
  const raw = (Array.isArray(value) ? value[0] : value)?.trim();

  return raw && raw.length <= 64 && /^[\w-]+$/.test(raw) ? raw : undefined;
};
