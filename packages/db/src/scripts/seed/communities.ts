import type { SeedCommunity } from "./types";

/** Post authors are keys of the seeded users (see `users.ts`). */
export const communities: SeedCommunity[] = [
  {
    slug: "riyadh-hikers",
    icon: "🥾",
    city: "Riyadh",
    tags: ["hiking", "desert"],
    en: {
      name: "Riyadh Hikers",
      description:
        "Weekend trails around Riyadh, from Wadi Hanifah to the Tuwaiq cliffs.",
    },
    ar: {
      name: "مشّاؤو الرياض",
      description:
        "مسارات نهاية الأسبوع حول الرياض من وادي حنيفة إلى جروف طويق.",
    },
    posts: [
      {
        author: "guest",
        body: "رجعت أمس من حافة العالم، الغروب كان خيالي. أنصح بأحذية مشي مريحة وجاكيت خفيف.",
        experienceSlug: "edge-of-the-world-sunset-hike",
      },
      {
        author: "khalid",
        body: "Anyone up for an early Wadi Hanifah walk this Friday? Easy pace, families welcome.",
      },
    ],
  },
  {
    slug: "saudi-coffee-lovers",
    icon: "☕",
    tags: ["coffee", "food"],
    en: {
      name: "Saudi Coffee Lovers",
      description:
        "Specialty roasters, traditional dallah coffee and where to find both.",
    },
    ar: {
      name: "عشاق القهوة السعودية",
      description: "محامص مختصة وقهوة الدلة التقليدية وأين تجدهما.",
    },
    posts: [
      {
        author: "sara",
        body: "جربت محمصة جديدة في الخبر، قهوتهم الخولانية تستاهل الزيارة.",
      },
      {
        author: "hostRiyadh",
        body: "في ورشة الطبخ النجدي نقدم القهوة السعودية مع التمر السكري. حياكم الله.",
        experienceSlug: "najdi-home-cooking-class",
      },
    ],
  },
  {
    slug: "heritage-explorers",
    icon: "🏛️",
    tags: ["heritage", "history"],
    en: {
      name: "Heritage Explorers",
      description:
        "Old towns, museums and UNESCO sites across the Kingdom and the Gulf.",
    },
    ar: {
      name: "مستكشفو التراث",
      description:
        "البلدات القديمة والمتاحف ومواقع اليونسكو في المملكة والخليج.",
    },
    posts: [
      {
        author: "noura",
        body: "The rawasheen in Al-Balad are even more beautiful in the late afternoon light. Go around 5pm.",
        experienceSlug: "al-balad-old-jeddah-walking-tour",
      },
      {
        author: "guest",
        body: "هل زار أحدكم رجال ألمع في الصيف؟ أفكر أروح مع العائلة.",
        experienceSlug: "abha-rijal-almaa-village-day",
      },
    ],
  },
  {
    slug: "family-weekends",
    icon: "👨‍👩‍👧",
    tags: ["family", "kids"],
    en: {
      name: "Family Weekends",
      description: "Ideas for outings that work for parents and children.",
    },
    ar: {
      name: "ويكند العائلة",
      description: "أفكار لطلعات تناسب الوالدين والأطفال.",
    },
    posts: [
      {
        author: "sara",
        body: "جولة الدراجات على كورنيش جدة كانت مناسبة جدًا لأطفالي، المسار آمن والمرشد صبور.",
        experienceSlug: "jeddah-corniche-family-cycling",
      },
      {
        author: "khalid",
        body: "Stargazing in the Red Sands was a hit with the kids. Bring an extra blanket.",
        experienceSlug: "red-sand-dunes-stargazing-camp",
      },
    ],
  },
  {
    slug: "red-sea-divers",
    icon: "🤿",
    city: "Jeddah",
    tags: ["diving", "sea"],
    en: {
      name: "Red Sea Divers",
      description:
        "Snorkelling and diving spots along the Red Sea coast, with trip reports.",
    },
    ar: {
      name: "غواصو البحر الأحمر",
      description:
        "مواقع السنوركل والغوص على ساحل البحر الأحمر مع تقارير الرحلات.",
    },
    posts: [
      {
        author: "hostJeddah",
        body: "الرؤية تحت الماء هذا الأسبوع ممتازة في أبحر. رحلاتنا الصباحية مفتوحة للحجز.",
        experienceSlug: "red-sea-snorkelling-boat-trip",
      },
      {
        author: "noura",
        body: "First time snorkelling and I saw a turtle! Thank you to the guide for staying close.",
      },
    ],
  },
];
