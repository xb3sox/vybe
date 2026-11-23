/**
 * VYBE one-off data-honesty patch — patches the LIVE db/custom.db in place.
 * Run: bun scripts/fix-data-honesty.ts
 *
 * Fixes (audit task 2-a):
 *  (a) every Review.comment rewritten to be unique DB-wide and contextually
 *      true for its own experience (rating / aggregates untouched);
 *  (b) future-slot occupancy reconciled with real bookings: booked =
 *      SUM(guests) of CONFIRMED/COMPLETED bookings, spotsLeft = spotsTotal -
 *      booked, FULL only when booked >= spotsTotal, unbooked slots left full;
 *  (c) two description copy artifacts (wrong host name "Kai" on Golden Hour
 *      Photo Walk, half-finished "Tariq-style guide" on Dawn Patrol Ridge
 *      Hike) — exact-clause replacement only;
 *  (d) stale "Monthly payout — January" note → month of the payout's actual
 *      createdAt.
 *
 * Never touches: bookings, payments, favorites, follows, communities,
 * ratings, review counts, or any other aggregate. Schema untouched. This
 * script is idempotent: re-running produces zero further changes.
 */
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

// ---------- shared review-generation machinery (mirrors scripts/seed.ts) ----------

type Tone = "r3" | "r4" | "r5";

// per-experience concrete details (grounded in the real highlights/included/
// description fields of each seeded listing)
const REVIEW_HOOKS: Record<string, string[]> = {
  "food-safari": ["the secret rooftop chai finale", "the creek-side kebab stop"],
  pottery: ["the real wheel time", "the glaze choice over cardamom chai"],
  surf: ["the first-wave photo", "the beach-shack coconut afterwards"],
  rooftop: ["the sunset skyline", "the solo-friendly icebreaker round"],
  desert: ["the camel walk at golden hour", "the stargazing from the private camp"],
  wine: ["the unhurried vineyard stroll", "the fire pit finish"],
  salsa: ["the live band two doors down", "the reserved table"],
  streetart: ["the legal paint wall", "the working studios we ducked into"],
  kayak: ["the sandbar swim stop", "the silent mangrove channel"],
  pasta: ["the long-table lunch of what we made", "the recipe booklet that actually works at home"],
  jazz: ["the reserved front table", "the welcome pour"],
  yoga: ["the guided breathwork", "the ginger shot afterwards"],
  photowalk: ["the rooftop review session", "the route planned around the light"],
  cocktails: ["shaking our own sours", "the pocket recipe card"],
  hike: ["the summit cardamom coffee", "the sunrise above the escarpment"],
  gallery: ["the after-hours access", "the fireside artist Q&A"],
  souk: ["the rooftop mint tea finale", "the haggling masterclass"],
  catamaran: ["the anchor stop for a swim", "the open-bar deck party"],
  festival: ["the wristbands sorted by music taste", "the DJ testing tomorrow's set"],
  "vinyl-pending": ["the first pressing on the analog rig", "the phones-in-basket rule"],
  "pearl-pending": ["the pearl-grading demo", "the swim in the chartless cove"],
};

const REVIEW_FRAGMENTS: Record<string, Record<Tone, string[]>> = {
  food: {
    r5: [
      "{hook1} alone was worth booking. {host} runs the evening like a friend showing {city} off, and nobody left hungry.",
      "Everything tasted intentional, and {hook1} was the standout. {host} kept our table laughing between courses.",
      "Come hungry and trust {host} completely. {hook1} lived up to every word of the listing, and {hook2} was the part I didn't expect to love.",
    ],
    r4: [
      "Really solid evening — {hook1} was exactly as promised. Only note: the night ran a touch shorter than I'd have liked.",
      "Great food and easy company. {hook1} delivered, though one stop felt a bit rushed before we settled in.",
      "Loved {hook1} and the pace suited our group. The final stretch felt slightly cramped, but {host} handled it gracefully.",
    ],
    r3: [
      "Good, not great. {hook1} was genuinely lovely, but the evening felt thinner than the price suggested.",
      "Decent outing with warm people. {hook1} delivered, though the pacing slipped and we idled longer than I wanted between stops.",
    ],
  },
  adventure: {
    r5: [
      "{hook1} was even better in person. {host} read the group perfectly, and {hook2} turned a good outing into a great one.",
      "Still smiling about this one. {hook1} absolutely delivers, and {host} kept first-timers comfortable the whole time.",
      "Wild, beautiful, well run. {hook1} is the moment I'll remember, and {hook2} felt like a small private bonus.",
    ],
    r4: [
      "Great outing — {hook1} was the highlight. Only note: the briefing ran long before we actually got moving.",
      "Really enjoyed this. {hook1} lived up to the photos, though one section felt more crowded than I expected.",
      "Solid adventure with a calm, capable host. {hook1} delivered; pack patience for the slower stretches.",
    ],
    r3: [
      "Fun overall, but shorter than I expected given the price. {hook1} was great while it lasted.",
      "Enjoyable with lovely people. {hook1} earned its billing, though the schedule felt loose and we waited around more than I'd have liked.",
    ],
  },
  nightlife: {
    r5: [
      "Best night out I've had in ages. {hook1} set the tone early and nobody left until the lights came up.",
      "{host} knows how to run a room. {hook1} was pure magic and the crowd was exactly the friendly mix the listing promised.",
      "The energy never dipped. {hook1} exceeded the hype and I left with friends I'm actually keeping.",
    ],
    r4: [
      "Really fun night — {hook1} was fantastic. The second half had a few waits, but the mood carried it.",
      "Great vibe and an easy crowd. {hook1} delivered; the venue just ran warm as the night peaked.",
      "Loved {hook1} and the overall setup. Only gripe: the start dragged while everyone trickled in.",
    ],
    r3: [
      "Fun but shorter than I expected given the ticket. {hook1} was the best part by far.",
      "Good crowd, decent energy. {hook1} worked, though the night peaked early and coasted after that.",
    ],
  },
  arts: {
    r5: [
      "{hook1} stayed with me for days. {host} answered every question patiently, like the art itself was the point.",
      "A rare, unhurried look behind the scenes. {hook1} was worth the trip alone, and {hook2} was a quiet bonus.",
      "Beautifully paced and genuinely personal. {hook1} deepened everything I thought I knew going in.",
    ],
    r4: [
      "Thoughtful and well run — {hook1} was excellent. A couple of segments rushed past the good stuff, though.",
      "Really glad I went. {hook1} is the draw and it delivers; the closing stretch felt a little cramped.",
      "Enjoyed it a lot. {hook1} alone justifies the price, even with the slow start.",
    ],
    r3: [
      "Interesting but lighter than I expected. {hook1} was genuinely great; the rest felt thin for the price.",
      "Pleasant enough with a friendly group. {hook1} earned its praise, though the session ended rather abruptly.",
    ],
  },
  music: {
    r5: [
      "Goosebumps, twice — {hook1} was everything the listing promised, and {host} made newcomers feel like regulars.",
      "{hook1} was the real thing, no dressing. The crowd leaned in from the first note and nobody wanted the final set to end.",
      "The room {host} has built is special. {hook1} delivered the atmosphere, and {hook2} made it easy to belong.",
    ],
    r4: [
      "Lovely evening of real music — {hook1} was superb. The room runs tight on space; that's my only note.",
      "Really enjoyed it. {hook1} delivered the atmosphere, though the second half started late.",
      "Great sound and a warm crowd. {hook1} is worth the trip; the gaps between sets ran long.",
    ],
    r3: [
      "Good, but the set felt shorter than I expected for the price. {hook1} was special while it lasted.",
      "Nice room and friendly people. {hook1} was the highlight, though the pacing sagged midway through.",
    ],
  },
  wellness: {
    r5: [
      "I floated out of there. {hook1} did exactly what it promises, and {host} gives beginners real options instead of one-size poses.",
      "The calmest morning I've had in months. {hook1} landed perfectly, and {hook2} felt like a small gift at the end.",
      "Gentle, grounding, genuinely welcoming. {hook1} was the reset I didn't know I needed.",
    ],
    r4: [
      "Lovely session overall — {hook1} was great. The group ran a touch large for true quiet, that's all.",
      "Really restorative. {hook1} delivered; arrival felt slightly rushed at the start.",
      "Warm, capable teaching and {hook1} was the highlight. I'd happily come back.",
    ],
    r3: [
      "Pleasant, but shorter and busier than I expected. {hook1} was the best part.",
      "Nice enough with kind people. {hook1} landed well, though the session felt thin for the price.",
    ],
  },
  learn: {
    r5: [
      "I left with something I actually made and the itch to keep going. {hook1} alone is worth booking, and {host} coaches without a hint of condescension.",
      "Exactly the class I hoped for. {hook1} finally clicked for me halfway through, and {hook2} sent everyone home grinning.",
      "Beginner-friendly without ever feeling watered down. {hook1} was the standout and I'd sign up for a follow-up tomorrow.",
    ],
    r4: [
      "Great hands-on session — {hook1} worked exactly as advertised. Materials ran scarce near the end; that's my only note.",
      "Really enjoyed learning here. {hook1} was clearer than any tutorial I've watched, though the session felt tight on time.",
      "Solid class with a patient host. {hook1} landed well; the take-home part felt a bit rushed.",
    ],
    r3: [
      "Useful, but shorter than I expected given the price. {hook1} was genuinely good.",
      "Learned the basics and enjoyed the group. {hook1} was solid; the depth just wasn't there for me.",
    ],
  },
  city: {
    r5: [
      "{host} shows you the {city} that guidebooks miss. {hook1} was the moment the whole trip turned.",
      "I walked away with a longer list than I arrived with. {hook1} alone was worth it, and the group clicked instantly.",
      "The best few hours of my week in {city}. {hook1} is exactly as advertised and {host} keeps it personal, not scripted.",
    ],
    r4: [
      "Great way to see a different side of {city}. {hook1} was excellent; the schedule felt a touch tight for lingering.",
      "Really enjoyed it. {hook1} delivered and the stories felt real, though the finale felt slightly hurried.",
      "Well run and warm. {hook1} is the highlight; wear better shoes than I did.",
    ],
    r3: [
      "Enjoyable stroll with good company. {hook1} was lovely, but the route felt shorter than the listing implied.",
      "Fine as an introduction. {hook1} earned its praise, though I wanted more depth for the price.",
    ],
  },
};
REVIEW_FRAGMENTS.default = REVIEW_FRAGMENTS.city;

// live-DB experience titles → seed def keys (for hook lookup)
const TITLE_TO_KEY: Record<string, string> = {
  "Midnight Street Food Safari": "food-safari",
  "Throw Your Own Pottery: Clay & Chai": "pottery",
  "Sunrise Surf & Swim Club": "surf",
  "Golden Hour Rooftop Sessions": "rooftop",
  "Dunes at Dusk: Desert Safari & BBQ": "desert",
  "Vineyard Tales: Wine Tasting Evening": "wine",
  "Salsa After Dark": "salsa",
  "Street Art Hunter Walk": "streetart",
  "Mangrove Kayak & Eco Tour": "kayak",
  "Pasta Nonna: Hands-On Cooking Class": "pasta",
  "Basement Jazz: Live Sessions": "jazz",
  "Beach Yoga & Breathwork": "yoga",
  "Golden Hour Photo Walk": "photowalk",
  "Craft Cocktails 101": "cocktails",
  "Dawn Patrol Ridge Hike": "hike",
  "After Hours at the Gallery": "gallery",
  "Souk Stories: Old Town Evening Walk": "souk",
  "Sunset Catamaran Social": "catamaran",
  "Beat District: Pre-Party Mixer": "festival",
  "Underground Vinyl Listening Night": "vinyl-pending",
  "Pearl Divers: Heritage Sail": "pearl-pending",
};

function toneOf(rating: number): Tone {
  return rating <= 3 ? "r3" : rating === 4 ? "r4" : "r5";
}

/** deterministic review-text generation; `variant` rotates fragments/hooks */
function generateReviewText(opts: {
  rating: number;
  expKey: string | null;
  category: string;
  city: string;
  hostFirst: string;
  variant: number;
}): string {
  const hooks = REVIEW_HOOKS[opts.expKey ?? ""] ?? ["the whole setup", "the little extras"];
  const bank = REVIEW_FRAGMENTS[opts.category] ?? REVIEW_FRAGMENTS.default;
  const toneBank = bank[toneOf(opts.rating)];
  const attempts = toneBank.length * 2;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const frag = toneBank[(opts.variant + attempt) % toneBank.length];
    const [h1, h2] = (opts.variant + attempt) % 2 === 1 ? [hooks[1], hooks[0]] : [hooks[0], hooks[1]];
    const text = frag
      .replaceAll("{hook1}", h1)
      .replaceAll("{hook2}", h2)
      .replaceAll("{city}", opts.city)
      .replaceAll("{host}", opts.hostFirst);
    // hooks are lowercase noun phrases — re-capitalize sentence starts
    return text.replace(/(^|[.!?]\s+)([a-z])/g, (_m, p, c) => p + c.toUpperCase());
  }
  throw new Error("unreachable");
}

function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

async function main() {
  console.log("🛠  VYBE data-honesty patch (db/custom.db, in-place)\n");

  // ================= (a) REVIEWS: dedupe + contextualize =================
  const reviews = await db.review.findMany({
    orderBy: { createdAt: "asc" },
    include: { experience: { include: { host: { select: { name: true } } } } },
  });
  console.log(`reviews found: ${reviews.length}`);
  const beforeTexts = reviews.map((r) => r.comment);
  const beforeUnique = new Set(beforeTexts).size;
  const usedComments = new Set<string>();
  let reviewsRewritten = 0;

  for (let i = 0; i < reviews.length; i++) {
    const review = reviews[i];
    const expKey = TITLE_TO_KEY[review.experience.title] ?? null;
    // deterministic variant = review index → stable, reproducible output
    let text = "";
    for (let attempt = 0; attempt < 6; attempt++) {
      text = generateReviewText({
        rating: review.rating, // rating stays; tone follows the existing rating
        expKey,
        category: review.experience.category,
        city: review.experience.city,
        hostFirst: review.experience.host.name.split(" ")[0],
        variant: i + attempt,
      });
      if (!usedComments.has(text)) break;
    }
    if (usedComments.has(text)) {
      throw new Error(`could not generate a unique comment for review ${review.id}`);
    }
    usedComments.add(text);
    if (text !== review.comment) {
      await db.review.update({ where: { id: review.id }, data: { comment: text } }); // comment ONLY
      reviewsRewritten++;
    }
    console.log(
      `  [${review.rating}] "${review.experience.title}" (${review.experience.city})\n` +
      `    before: ${fnv1a(beforeTexts[i])} "${beforeTexts[i].slice(0, 72)}${beforeTexts[i].length > 72 ? "…" : ""}"\n` +
      `    after : ${fnv1a(text)} "${text}"`
    );
  }
  console.log(`\nrewritten: ${reviewsRewritten}/${reviews.length} | unique before: ${beforeUnique} → after: ${usedComments.size}`);

  // ================= (b) FUTURE-SLOT OCCUPANCY RECONCILIATION =================
  const now = new Date();
  const slots = await db.availability.findMany({
    where: { startAt: { gt: now } },
    include: {
      bookings: { select: { guests: true, status: true } },
      experience: { select: { category: true, title: true } },
    },
    orderBy: [{ experienceId: "asc" }, { startAt: "asc" }],
  });
  const byCategory: Record<string, number> = {};
  let slotsFixed = 0;
  const fullToOpen: string[] = [];
  const phantomToFull: string[] = [];
  for (const slot of slots) {
    const booked = slot.bookings
      .filter((b) => b.status === "CONFIRMED" || b.status === "COMPLETED")
      .reduce((sum, b) => sum + b.guests, 0);
    let nextStatus = "OPEN";
    let nextLeft = slot.spotsTotal;
    if (booked > 0) {
      nextLeft = slot.spotsTotal - booked;
      if (nextLeft <= 0) {
        nextStatus = "FULL";
        nextLeft = 0;
      }
    }
    // guard (per spec): spotsLeft <= 0 with booked == 0 is impossible —
    // an unbooked slot is always OPEN with its full capacity
    if (nextStatus !== slot.status || nextLeft !== slot.spotsLeft) {
      await db.availability.update({
        where: { id: slot.id },
        data: { status: nextStatus, spotsLeft: nextLeft },
      });
      slotsFixed++;
      const cat = slot.experience.category;
      byCategory[cat] = (byCategory[cat] ?? 0) + 1;
      const line = `${slot.experience.title}: ${slot.status} ${slot.spotsLeft}/${slot.spotsTotal} → ${nextStatus} ${nextLeft}/${slot.spotsTotal} (booked=${booked})`;
      if (slot.status === "FULL") fullToOpen.push(line);
      else if (nextStatus === "FULL") phantomToFull.push(line);
    }
  }
  console.log(`\nfuture slots scanned: ${slots.length} | reconciled: ${slotsFixed}`);
  console.log("  by category:", byCategory);
  for (const line of fullToOpen) console.log("  FULL→OPEN  " + line);
  for (const line of phantomToFull) console.log("  →FULL      " + line);

  // ================= (c) DESCRIPTION ARTIFACTS =================
  const artifactFixes: { title: string; from: string; to: string }[] = [
    { title: "Golden Hour Photo Walk", from: "while Kai coaches composition, light and phone-camera tricks live", to: "while Rania coaches composition, light and phone-camera tricks live" },
    { title: "Dawn Patrol Ridge Hike", from: "Your host Tariq-style guide handles pace, safety and trail snacks", to: "Your host handles pace, safety and trail snacks" },
  ];
  for (const fix of artifactFixes) {
    const exp = await db.experience.findFirst({ where: { title: fix.title }, select: { id: true, description: true } });
    if (!exp) {
      console.log(`\ndescription: "${fix.title}" not found — skipped`);
      continue;
    }
    if (!exp.description.includes(fix.from)) {
      console.log(`\ndescription: "${fix.title}" — artifact clause not present (already fixed?) — no change`);
      continue;
    }
    const nextDescription = exp.description.replace(fix.from, fix.to);
    await db.experience.update({ where: { id: exp.id }, data: { description: nextDescription } });
    console.log(`\ndescription fixed: "${fix.title}"\n  before: ${fnv1a(exp.description)} …${exp.description.slice(exp.description.indexOf(fix.from) - 20, exp.description.indexOf(fix.from) + fix.from.length + 20)}…\n  after : ${fnv1a(nextDescription)} …${nextDescription.slice(nextDescription.indexOf(fix.to) - 20, nextDescription.indexOf(fix.to) + fix.to.length + 20)}…`);
  }

  // ================= (d) STALE PAYOUT NOTE =================
  const stalePayout = await db.payout.findFirst({ where: { note: "Monthly payout — January" } });
  if (stalePayout) {
    const month = new Date(stalePayout.createdAt).toLocaleString("en-US", { month: "long" });
    const nextNote = `Monthly payout — ${month}`;
    await db.payout.update({ where: { id: stalePayout.id }, data: { note: nextNote } });
    console.log(`\npayout note fixed: ${stalePayout.id}\n  before: "${stalePayout.note}" (createdAt ${stalePayout.createdAt.toISOString()})\n  after : "${nextNote}"`);
  } else {
    console.log("\npayout note: no stale \"Monthly payout — January\" row found — no change");
  }

  // ================= IN-SCRIPT VERIFICATION =================
  const dupRows = await db.$queryRaw<{ c: number }[]>`SELECT COUNT(*) AS c FROM (SELECT comment, COUNT(*) AS c FROM Review GROUP BY comment HAVING c > 1)`;
  const badSlots = await db.$queryRaw<{ c: number }[]>`
    SELECT COUNT(*) AS c FROM Availability a
    WHERE a.startAt > ${now.getTime()}
      AND (
        (SELECT COALESCE(SUM(b.guests), 0) FROM Booking b WHERE b.availabilityId = a.id AND b.status IN ('CONFIRMED','COMPLETED')) = 0
          AND (a.spotsLeft != a.spotsTotal OR a.status != 'OPEN')
        OR
        (SELECT COALESCE(SUM(b.guests), 0) FROM Booking b WHERE b.availabilityId = a.id AND b.status IN ('CONFIRMED','COMPLETED')) > 0
          AND a.spotsLeft != a.spotsTotal - (SELECT COALESCE(SUM(b.guests), 0) FROM Booking b WHERE b.availabilityId = a.id AND b.status IN ('CONFIRMED','COMPLETED'))
      )`;
  console.log(`\nverify — duplicate comment groups: ${dupRows[0].c} (must be 0)`);
  console.log(`verify — future slots violating reconciliation: ${badSlots[0].c} (must be 0)`);

  console.log("\n✅ Data-honesty patch complete.");
}

main()
  .catch((e) => {
    console.error("Patch failed:", e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
