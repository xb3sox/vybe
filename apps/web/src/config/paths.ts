  /** Fake provider hosted page (non-production only). */
  checkoutPay: (ref: string) => `/checkout/pay?ref=${encodeURIComponent(ref)}`,
  checkoutReturn: (bookingId: string, isAmend = false) =>
    `/checkout/return?booking=${bookingId}${isAmend ? "&kind=amend" : ""}`,
const ADMIN_PREFIX = "/admin";
const AUTH_PREFIX = "/auth";
const HOST_PREFIX = "/host";
const ACCOUNT_PREFIX = "/account";
const LEGAL_PREFIX = "/legal";

const API_PREFIX = "/api";

const pathsConfig = {
  index: "/",
  experiences: {
    index: "/experiences",
    experience: (slug: string) => `/experiences/${slug}`,
  },
  communities: {
    index: "/communities",
    community: (slug: string) => `/communities/${slug}`,
  },
  /** Owned by Booking. Discover links here from "Reserve". */
  checkout: (slotId: string, guests: number) =>
    `/checkout?slot=${encodeURIComponent(slotId)}&guests=${guests}`,
  trips: "/trips",
  trip: (id: string) => `/trips/${id}`,
  /** Fake provider hosted page (never in production). */
  checkoutPay: (ref: string) => `/checkout/pay?ref=${encodeURIComponent(ref)}`,
  checkoutReturn: (bookingId: string, isAmend = false) =>
    `/checkout/return?booking=${bookingId}${isAmend ? "&kind=amend" : ""}`,
  messages: "/messages",
  wishlist: "/wishlist",
  profile: (id: string) => `/profile/${id}`,
  account: {
    index: ACCOUNT_PREFIX,
    security: `${ACCOUNT_PREFIX}/security`,
  },
  host: {
    index: HOST_PREFIX,
    listings: {
      index: `${HOST_PREFIX}/listings`,
      new: `${HOST_PREFIX}/listings/new`,
    },
    calendar: `${HOST_PREFIX}/calendar`,
    bookings: `${HOST_PREFIX}/bookings`,
    earnings: `${HOST_PREFIX}/earnings`,
  },
  admin: {
    index: ADMIN_PREFIX,
    listings: `${ADMIN_PREFIX}/listings`,
    users: {
      index: `${ADMIN_PREFIX}/users`,
      user: (id: string) => `${ADMIN_PREFIX}/users/${id}`,
    },
    reports: `${ADMIN_PREFIX}/reports`,
    payouts: `${ADMIN_PREFIX}/payouts`,
    content: `${ADMIN_PREFIX}/content`,
  },
  marketing: {
    becomeAHost: "/become-a-host",
    howItWorks: "/how-it-works",
    trust: "/trust",
    help: "/help",
    contact: "/contact",
    legal: (slug: string) => `${LEGAL_PREFIX}/${slug}`,
  },
  auth: {
    login: `${AUTH_PREFIX}/login`,
    register: `${AUTH_PREFIX}/register`,
    forgotPassword: `${AUTH_PREFIX}/password/forgot`,
    updatePassword: `${AUTH_PREFIX}/password/update`,
    error: `${AUTH_PREFIX}/error`,
  },
} as const;

export {
  pathsConfig,
  ADMIN_PREFIX,
  AUTH_PREFIX,
  HOST_PREFIX,
  ACCOUNT_PREFIX,
  API_PREFIX,
  LEGAL_PREFIX,
};
