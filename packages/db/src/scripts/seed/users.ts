import { AccountType, UserRole } from "@workspace/shared/constants";

/**
 * DEV-ONLY demo accounts. All are email-verified and share SEED_PASSWORD.
 * The first four are the documented logins; the rest only add believable
 * reviews and community activity.
 */
export const seedUsers = {
  guest: {
    id: "seed_guest",
    email: "guest@vybe.test",
    name: "ريم العتيبي",
    role: UserRole.GUEST,
    accountType: AccountType.INDIVIDUAL,
    city: "Riyadh",
    locale: "ar",
    bio: "أحب الطلعات البرية وتجربة المطابخ المحلية.",
  },
  hostRiyadh: {
    id: "seed_host_riyadh",
    email: "host.riyadh@vybe.test",
    name: "فهد القحطاني",
    role: UserRole.HOST,
    accountType: AccountType.INDIVIDUAL,
    city: "Riyadh",
    locale: "ar",
    bio: "مرشد سياحي مرخّص، أنظم رحلات نجد والعُلا وعسير منذ 2017.",
  },
  hostJeddah: {
    id: "seed_host_jeddah",
    email: "host.jeddah@vybe.test",
    name: "Lina Al-Harbi",
    role: UserRole.HOST,
    accountType: AccountType.BUSINESS,
    city: "Jeddah",
    locale: "en",
    bio: "Founder of a small Jeddah tour company running sea and heritage trips across the Gulf.",
  },
  admin: {
    id: "seed_admin",
    email: "admin@vybe.test",
    name: "Vybe Admin",
    role: UserRole.ADMIN,
    accountType: AccountType.INDIVIDUAL,
    city: "Riyadh",
    locale: "en",
    bio: null,
  },
  sara: {
    id: "seed_member_sara",
    email: "sara@vybe.test",
    name: "سارة الدوسري",
    role: UserRole.GUEST,
    accountType: AccountType.INDIVIDUAL,
    city: "Khobar",
    locale: "ar",
    bio: null,
  },
  khalid: {
    id: "seed_member_khalid",
    email: "khalid@vybe.test",
    name: "Khalid Al-Mutairi",
    role: UserRole.GUEST,
    accountType: AccountType.INDIVIDUAL,
    city: "Riyadh",
    locale: "en",
    bio: null,
  },
  noura: {
    id: "seed_member_noura",
    email: "noura@vybe.test",
    name: "Noura Al-Zahrani",
    role: UserRole.GUEST,
    accountType: AccountType.INDIVIDUAL,
    city: "Jeddah",
    locale: "en",
    bio: null,
  },
} as const;

export type SeedUserKey = keyof typeof seedUsers;

export const isSeedUserKey = (key: string): key is SeedUserKey =>
  key in seedUsers;

/** Reviews rotate through these; all are from completed (attended) bookings. */
export const seedReviews: { rating: number; comment: string }[] = [
  {
    rating: 5,
    comment: "تجربة رائعة وتنظيم ممتاز. المرشد كان ملمًّا بكل التفاصيل.",
  },
  {
    rating: 5,
    comment:
      "Well organised and genuinely local. We learned a lot and felt looked after.",
  },
  { rating: 4, comment: "جميلة جدًا، بس أتمنى لو كانت المدة أطول شوي." },
  {
    rating: 5,
    comment:
      "Perfect for a family afternoon. The kids are still talking about it.",
  },
  {
    rating: 4,
    comment: "Great host and a lovely group. Start time was slightly late.",
  },
  { rating: 5, comment: "من أفضل التجارب اللي حجزتها، أنصح فيها بقوة." },
];
