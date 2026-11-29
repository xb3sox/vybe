/** The help centre's questions, in display order. Text lives in the `help` namespace. */
export const FAQ_GROUPS = [
  {
    key: "guests",
    items: [
      "book",
      "account",
      "meetingPoint",
      "contactHost",
      "changeGuests",
      "reschedule",
      "review",
      "audience",
    ],
  },
  {
    key: "hosts",
    items: [
      "become",
      "approval",
      "fee",
      "payout",
      "cancel",
      "photos",
      "price",
      "taxes",
      "pause",
    ],
  },
  {
    key: "payments",
    items: ["methods", "fee", "vat", "refund", "refundTime", "failed", "card"],
  },
  {
    key: "account",
    items: ["verify", "password", "twoFactor", "language", "delete"],
  },
  {
    key: "safety",
    items: ["report", "block", "hostCheck", "insurance", "emergency"],
  },
] as const;

const DIACRITICS = /[ً-ٰٟـ]/g;
const ALEF_FORMS = /[أإآ]/g;

/**
 * Folds text for matching: lower case, no Arabic diacritics or tatweel, and the
 * letter forms people type interchangeably (alef with hamza or madda, ta marbuta,
 * alef maqsura) made equal.
 */
export const foldText = (text: string) =>
  text
    .toLowerCase()
    .replaceAll(DIACRITICS, "")
    .replaceAll(ALEF_FORMS, "ا")
    .replaceAll("ة", "ه")
    .replaceAll("ى", "ي")
    .replaceAll(/\s+/g, " ")
    .trim();
