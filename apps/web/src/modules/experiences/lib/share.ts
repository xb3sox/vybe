/**
 * A plain WhatsApp share link (no SDK): opens WhatsApp, or WhatsApp Web, with
 * the localized message and the public URL, which WhatsApp turns into a preview.
 */
export const whatsAppShareUrl = (text: string, url: string) =>
  `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`;
