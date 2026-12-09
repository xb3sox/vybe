/**
 * VYBE seed — rich, realistic marketplace data.
 * Run: bun scripts/seed.ts
 */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import seedImages from "./seed-images.json";
import { SERVICE_FEE_RATE } from "../src/lib/constants"; // [R5-A-10] single source of truth for the fee rate

const db = new PrismaClient();

const IMG = seedImages as Record<string, string[]>;
function imgs(group: keyof typeof IMG, n: number, offset = 0): string[] {
  const arr = IMG[group as string] || [];
  if (arr.length === 0) return [];
  return Array.from({ length: n }, (_, k) => arr[(offset + k) % arr.length]);
}

// deterministic pseudo-random
let seedState = 42;
function rnd(): number {
  seedState = (seedState * 1664525 + 1013904223) % 4294967296;
  return seedState / 4294967296;
}
function pick<T>(arr: T[]): T {
  return arr[Math.floor(rnd() * arr.length)];
}
function intBetween(min: number, max: number): number {
  return Math.floor(min + rnd() * (max - min + 1));
}
function bookingCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < 6; i++) s += chars[Math.floor(rnd() * chars.length)];
  return `VYB-${s}`;
}

const CITIES = {
  Dubai: { lat: 25.2048, lng: 55.2708, country: "United Arab Emirates" },
  Riyadh: { lat: 24.7136, lng: 46.6753, country: "Saudi Arabia" },
  Jeddah: { lat: 21.4858, lng: 39.1925, country: "Saudi Arabia" },
  Lisbon: { lat: 38.7223, lng: -9.1393, country: "Portugal" },
  Barcelona: { lat: 41.3874, lng: 2.1686, country: "Spain" },
  Tokyo: { lat: 35.6762, lng: 139.6503, country: "Japan" },
  Bali: { lat: -8.4095, lng: 115.1889, country: "Indonesia" },
  Marrakech: { lat: 31.6295, lng: -7.9811, country: "Morocco" },
  "Mexico City": { lat: 19.4326, lng: -99.1332, country: "Mexico" },
  "New York": { lat: 40.7128, lng: -74.006, country: "United States" },
};


async function main() {
  console.log("🌱 Seeding VYBE...");

  // Round-4 audit [B-F1]: the seed WIPES every table. Refuse to run against a
  // production-looking environment or a non-empty database without an explicit
  // override — a stray `bun scripts/seed.ts` must never destroy real data.
  if (process.env.NODE_ENV === "production" && process.env.SEED_FORCE !== "1") {
    console.error(
      "❌ Refusing to seed: NODE_ENV=production. Set SEED_FORCE=1 to override."
    );
    process.exit(1);
  }
  const existingUsers = await db.user.count();
  if (existingUsers > 0 && process.env.SEED_FORCE !== "1") {
    console.error(
      `❌ Refusing to seed: database is not empty (${existingUsers} users). ` +
        "Re-running the seed would DELETE all data. Set SEED_FORCE=1 to override."
    );
    process.exit(1);
  }

  // ---- wipe (FK-safe order) ----
  await db.notification.deleteMany();
  await db.payment.deleteMany();
  await db.review.deleteMany();
  await db.booking.deleteMany();
  await db.availability.deleteMany();
  await db.favorite.deleteMany();
  await db.communityPost.deleteMany();
  await db.communityMembership.deleteMany();
  await db.community.deleteMany();
  await db.conversation.deleteMany();
  await db.message.deleteMany();
  await db.report.deleteMany();
  await db.payout.deleteMany();
  await db.experience.deleteMany();
  await db.user.deleteMany();

  // [R67/RV-M1] cost 12 (was 10): must match hashPassword + the login
  // route's DUMMY_HASH — a cost-10 seed hash made wrong-password logins
  // ~3.4x faster than unknown-email logins, a measured account-existence
  // timing oracle on the seeded cohort. Existing cost-10 rows are upgraded
  // transparently at each successful login (login/route.ts).
  const pwGuest = await bcrypt.hash("Demo123!", 12);
  const pwHost = await bcrypt.hash("Host123!", 12);
  const pwAdmin = await bcrypt.hash("Admin123!", 12);

  // ================= USERS =================
  const admin = await db.user.create({
    data: {
      email: "admin@vybe.io", name: "Nova Reyes", passwordHash: pwAdmin, role: "ADMIN",
      avatarColor: "#191411", city: "Dubai", country: "United Arab Emirates",
      bio: "Keeping VYBE safe, trusted, and fun. Trust & Safety at VYBE HQ.",
      interests: JSON.stringify(["culture", "foodie"]), languages: JSON.stringify(["English", "Arabic"]),
    },
  });

  const demo = await db.user.create({
    data: {
      email: "demo@vybe.io", name: "Alex Rivera", passwordHash: pwGuest, role: "GUEST",
      avatarColor: "#FF4D2E", city: "Dubai", country: "United Arab Emirates",
      bio: "New in town and collecting experiences instead of things. Always up for street food and rooftop sunsets.",
      interests: JSON.stringify(["foodie", "nightlife", "music", "coffee", "adventure"]),
      languages: JSON.stringify(["English", "Spanish"]),
    },
  });

  const guestDefs = [
    { email: "jordan@vybe.io", name: "Jordan Blake", color: "#2FA97D", city: "London", ints: ["hiking", "adventure", "photography", "crafts"] },
    { email: "priya@vybe.io", name: "Priya Nair", color: "#B45ADF", city: "Dubai", ints: ["yoga", "wellness", "cooking", "coffee"] },
    { email: "sam@vybe.io", name: "Sam Carter", color: "#F59E0B", city: "Barcelona", ints: ["party", "dancing", "nightlife", "music"] },
    { email: "nina@vybe.io", name: "Nina Petrova", color: "#E84AA0", city: "Lisbon", ints: ["street-art", "culture", "wine", "photography"] },
    { email: "marco@vybe.io", name: "Marco Silva", color: "#8A6BE0", city: "Lisbon", ints: ["surf", "adventure", "foodie", "hiking"] },
    { email: "elena@vybe.io", name: "Elena Cruz", color: "#2FD1A3", city: "Dubai", ints: ["foodie", "crafts", "coffee", "wellness"] },
    { email: "tariq@vybe.io", name: "Tariq Haddad", color: "#C96F4A", city: "Riyadh", ints: ["culture", "foodie", "hiking", "photography"] },
  ];
  const guests: Record<string, { id: string; name: string }> = {};
  for (const g of guestDefs) {
    const u = await db.user.create({
      data: {
        email: g.email, name: g.name, passwordHash: pwGuest, role: "GUEST",
        avatarColor: g.color, city: g.city,
        interests: JSON.stringify(g.ints),
        languages: JSON.stringify(["English"]),
        bio: `${g.name} — here for the vibes and new faces.`,
      },
    });
    guests[g.email] = { id: u.id, name: g.name };
  }

  // hosts
  const maya = await db.user.create({
    data: {
      email: "maya@vybe.io", name: "Maya Chen", passwordHash: pwHost, role: "HOST", isHost: true,
      avatarColor: "#E84AA0", city: "Dubai", country: "United Arab Emirates",
      bio: "Ex-chef turned full-time food storyteller. I've eaten my way through 23 countries — now I take small crews to the tables locals actually line up for.",
      interests: JSON.stringify(["foodie", "cooking", "coffee", "culture"]),
      languages: JSON.stringify(["English", "Mandarin", "Arabic"]),
      rating: 4.9, reviewCount: 4, responseRate: 98,
    },
  });
  const leo = await db.user.create({
    data: {
      email: "leo@vybe.io", name: "Leo Dupont", passwordHash: pwHost, role: "HOST", isHost: true,
      avatarColor: "#F59E0B", city: "Barcelona", country: "Spain",
      bio: "Vinyl collector, sunset chaser, professional playlist maker. I throw the parties I always wished existed.",
      interests: JSON.stringify(["music", "nightlife", "party", "dancing"]),
      languages: JSON.stringify(["English", "French", "Spanish"]),
      rating: 4.8, reviewCount: 2, responseRate: 94,
    },
  });
  const sofia = await db.user.create({
    data: {
      email: "sofia@vybe.io", name: "Sofia Reyes", passwordHash: pwHost, role: "HOST", isHost: true,
      avatarColor: "#B45ADF", city: "Lisbon", country: "Portugal",
      bio: "Street-art nerd and muralist. If a wall can talk, I'll tell you what it's saying.",
      interests: JSON.stringify(["street-art", "culture", "crafts", "photography"]),
      languages: JSON.stringify(["English", "Spanish", "Portuguese"]),
      rating: 4.9, reviewCount: 2, responseRate: 96,
    },
  });
  const kai = await db.user.create({
    data: {
      email: "kai@vybe.io", name: "Kai Nakamura", passwordHash: pwHost, role: "HOST", isHost: true,
      avatarColor: "#2FA97D", city: "Bali", country: "Indonesia",
      bio: "ISA-certified surf coach and dive master. Ocean first, everything else second.",
      interests: JSON.stringify(["surf", "adventure", "hiking", "wellness"]),
      languages: JSON.stringify(["English", "Japanese"]),
      rating: 5.0, reviewCount: 3, responseRate: 99,
    },
  });
  const aurora = await db.user.create({
    data: {
      email: "aurora@vybe.io", name: "Aurora Wellness Co.", passwordHash: pwHost, role: "BUSINESS", isHost: true,
      accountType: "BUSINESS",
      avatarColor: "#2FD1A3", city: "Dubai", country: "United Arab Emirates",
      bio: "A collective of certified yoga teachers, breathwork coaches and sound healers bringing calm to the city that never slows down.",
      interests: JSON.stringify(["wellness", "yoga"]),
      languages: JSON.stringify(["English", "Arabic"]),
      rating: 4.7, reviewCount: 2, responseRate: 97,
    },
  });
  const rania = await db.user.create({
    data: {
      email: "rania@vybe.io", name: "Rania Al-Farsi", passwordHash: pwHost, role: "HOST", isHost: true,
      avatarColor: "#C96F4A", city: "Riyadh", country: "Saudi Arabia",
      bio: "Storyteller of old towns, souks and Saudi coffee rituals. History is better with coffee in hand.",
      interests: JSON.stringify(["culture", "foodie", "photography", "hiking"]),
      languages: JSON.stringify(["Arabic", "English"]),
      rating: 4.8, reviewCount: 1, responseRate: 95,
    },
  });
  const hosts = { maya, leo, sofia, kai, aurora, rania };
  console.log(`  users: ${await db.user.count()}`);

  // ================= EXPERIENCES =================
  type ExpDef = {
    key: string; host: keyof typeof hosts; title: string; tagline: string; description: string;
    category: string; tags: string[]; city: keyof typeof CITIES; jitter: [number, number];
    price: number; durationMins: number; maxGuests: number; groups: string[]; imgN: number;
    highlights: string[]; included: string[]; toBring: string[]; meetingPoint: string;
    featured?: boolean; popularity: number; viewCount: number; hours: number[]; // preferred start hours
    durationLabelNote?: string;
  };

  const expDefs: ExpDef[] = [
    {
      key: "food-safari", host: "maya", title: "Midnight Street Food Safari",
      tagline: "Six stops, one night, the Dubai locals never show tourists.",
      description:
        "When the sun goes down, Dubai's real kitchen opens. We'll weave through neon-lit alleys from Al Rigga to the creek, tasting our way through Pakistani karak chai, Emirati chebab pancakes, Iranian grilled kebabs, and Filipino halo-halo. You'll meet the families behind the stalls — most have been feeding the city for 30+ years. Come hungry: six tastings, one secret rooftop chai finale, and stories you won't find in any guidebook. Small groups only, because the best stalls fit six people.",
      category: "food", tags: ["foodie", "nightlife", "culture", "coffee"], city: "Dubai", jitter: [0.008, -0.006],
      price: 59, durationMins: 210, maxGuests: 8, groups: ["1", "17"], imgN: 4,
      highlights: [
        "6 tastings across 4 cuisines",
        "Secret rooftop chai finale",
        "Meet third-generation stall owners",
        "Vegetarian options at every stop",
      ],
      included: ["All food & drinks", "Local guide", "Bottled water", "Hotel-area pickup on foot"],
      toBring: ["Comfortable shoes", "Big appetite"],
      meetingPoint: "Al Rigga Metro Station, Exit 2",
      featured: true, popularity: 240, viewCount: 1890, hours: [19, 20],
    },
    {
      key: "pottery", host: "maya", title: "Throw Your Own Pottery: Clay & Chai",
      tagline: "Wheels, clay, and cardamom chai in Alserkal's coziest studio.",
      description:
        "Two hours of pure hands-in-clay joy. A ceramic artist walks you through centering, pulling and shaping your first bowl on a real potter's wheel — no experience needed, no perfect shapes expected. While your piece rests, we pour cardamom chai and pass around glazes to choose. Your piece is fired and ready for pickup in 10 days (or shipped anywhere in the UAE). Total beginners leave with something they're genuinely proud of. Couples, solo travelers, and first-daters welcome.",
      category: "learn", tags: ["crafts", "culture", "foodie"], city: "Dubai", jitter: [-0.004, 0.009],
      price: 75, durationMins: 120, maxGuests: 6, groups: ["2"], imgN: 4,
      highlights: ["Real potter's wheel time", "Firing + glaze included", "Cardamom chai & dates", "Take home your creation"],
      included: ["All materials & firing", "Apron", "Chai & snacks"],
      toBring: ["Short nails help!", "Clothes you can get messy"],
      meetingPoint: "Alserkal Avenue, Warehouse 44",
      popularity: 150, viewCount: 980, hours: [15, 17],
    },
    {
      key: "surf", host: "kai", title: "Sunrise Surf & Swim Club",
      tagline: "First waves, warm water, zero egos. Beginners start here.",
      description:
        "The ocean at 6:30 AM is a different planet — glassy water, golden light, and waves that forgive beginners. ISA-certified coach Kai runs a 2.5-hour session: 20 minutes of beach technique, then straight into the water with soft-top boards sized for stability. Most guests stand up in their first session. After, we rinse off with fresh coconut and tropical fruit at the beach shack. Group is capped at 8 so everyone gets real coaching, not just supervision.",
      category: "adventure", tags: ["surf", "adventure", "wellness"], city: "Bali", jitter: [0.012, 0.004],
      price: 45, durationMins: 150, maxGuests: 8, groups: ["3"], imgN: 4,
      highlights: ["95% first-timers stand up", "Soft-top beginner boards", "Coconut & fruit after surf", "Photos of your first wave"],
      included: ["Board & rash guard", "ISA-certified coaching", "Coconut water", "Beach photos"],
      toBring: ["Swimwear", "Reef-safe sunscreen", "Towel"],
      meetingPoint: "Batu Bolong Beach, Canggu",
      featured: true, popularity: 280, viewCount: 2210, hours: [6, 7],
    },
    {
      key: "rooftop", host: "leo", title: "Golden Hour Rooftop Sessions",
      tagline: "Live DJ, skyline views, and the sunset everyone posts about.",
      description:
        "Every Thursday the city's best-kept rooftop opens its doors to just 25 VYBE guests. A live DJ spins sunset-flavored house while the sky does its thing over the skyline. We keep it intimate — no lines, no bottle service theater, just good people, signature mocktails and cocktails crafted by a guest bartender, and a horizon that does the heavy lifting. Icebreaker cards on every table, because half our guests come solo and leave with new friends.",
      category: "nightlife", tags: ["nightlife", "party", "music"], city: "Dubai", jitter: [-0.01, 0.011],
      price: 65, durationMins: 180, maxGuests: 25, groups: ["4"], imgN: 4,
      highlights: ["Panoramic skyline sunset", "Live DJ set", "2 signature drinks included", "Solo-friendly icebreakers"],
      included: ["2 drinks", "Welcome snack board", "DJ set"],
      toBring: ["Your best golden-hour energy"],
      meetingPoint: "Rooftop entrance on 43rd floor — pin sent after booking",
      featured: true, popularity: 320, viewCount: 3050, hours: [17, 18],
    },
    {
      key: "desert", host: "rania", title: "Dunes at Dusk: Desert Safari & BBQ",
      tagline: "Camels, dune ridges and a campfire feast under the stars.",
      description:
        "We leave the city at 4 PM and trade skyscrapers for rolling amber dunes within the hour. Ride the ridges with a pro driver, then slow down — a camel walk at golden hour, sandboarding for the brave, and henna for the relaxed. As the sky turns violet, we gather at our private camp: grilled lamb and saffron rice, live oud music, and astronomer-guided stargazing far from city lights. You'll ride back with sand in your shoes and stories in your phone.",
      category: "adventure", tags: ["adventure", "culture", "foodie"], city: "Dubai", jitter: [0.03, -0.04],
      price: 89, durationMins: 300, maxGuests: 12, groups: ["5"], imgN: 4,
      highlights: ["Dune drive with pro drivers", "Camel sunset walk", "Live oud at camp", "Telescope stargazing"],
      included: ["4x4 transport", "BBQ dinner & soft drinks", "Camel ride", "Sandboards"],
      toBring: ["Closed shoes", "Light jacket", "Camera"],
      meetingPoint: "Hotel pickup — exact time sent after booking",
      featured: true, popularity: 410, viewCount: 4100, hours: [16],
    },
    {
      key: "wine", host: "sofia", title: "Vineyard Tales: Wine Tasting Evening",
      tagline: "Five Portuguese pours, one vineyard, zero snobbery.",
      description:
        "An unhurried evening at a family vineyard outside Lisbon. The fourth-generation owner walks you through five wines — from crisp Vinho Verde to a fortified finale — paired with local cheeses, chouriço and warm bread. You'll learn to taste like a winemaker without a single pretentious word. Between pours, we stroll the rows at sunset and finish around the fire pit. Come solo or bring your crew; the long table makes everyone neighbors.",
      category: "food", tags: ["wine", "foodie", "culture"], city: "Lisbon", jitter: [-0.02, 0.03],
      price: 69, durationMins: 180, maxGuests: 10, groups: ["6"], imgN: 4,
      highlights: ["5 guided tastings", "Fourth-generation winemaker", "Cheese & chouriço pairings", "Fire pit finale"],
      included: ["All tastings", "Food pairings", "Vineyard walk"],
      toBring: ["An open palate"],
      meetingPoint: "Shuttle included — pickup at Marquês de Pombal",
      popularity: 190, viewCount: 1420, hours: [18],
    },
    {
      key: "salsa", host: "leo", title: "Salsa After Dark",
      tagline: "One hour of lessons, four hours of party. Partners not required.",
      description:
        "The night starts in a mirrored studio where patient instructors break down salsa basics — by minute 40 you'll be doing turns to live percussion. At 10 PM we migrate two doors down to the actual club, where a live band plays until 2 AM and our group gets a reserved table. Half the room is regulars, half is VYBE first-timers, nobody sits still. No partner needed — we rotate. Heels optional, smile mandatory.",
      category: "nightlife", tags: ["dancing", "nightlife", "party", "music"], city: "Mexico City", jitter: [0.005, -0.008],
      price: 39, durationMins: 240, maxGuests: 20, groups: ["7"], imgN: 4,
      highlights: ["45-min beginner lesson", "Live salsa band", "Reserved group table", "1 welcome cocktail"],
      included: ["Lesson", "Club entry", "Welcome cocktail"],
      toBring: ["Shoes you can spin in"],
      meetingPoint: "Studio Venenu, Colonia Roma",
      popularity: 260, viewCount: 2300, hours: [21],
    },
    {
      key: "streetart", host: "sofia", title: "Street Art Hunter Walk",
      tagline: "Lisbon's walls are a museum that changes every week.",
      description:
        "Sofia — a working muralist — takes you through the alfama-to-mouraria graffiti corridor where the city's boldest artists repaint the story every month. You'll learn to read tags, spot a Vhils chiseled portrait from a tram window, and visit two working studios where artists are mid-piece. We end at a legal paint wall where you can leave your own tag (yes, really — spray cans provided). Photography friendly; the light is ridiculous.",
      category: "arts", tags: ["street-art", "culture", "photography"], city: "Lisbon", jitter: [0.004, 0.006],
      price: 35, durationMins: 120, maxGuests: 10, groups: ["8"], imgN: 4,
      highlights: ["Guided by a working muralist", "Two live studio visits", "Paint your own tag on the legal wall", "Best photo spots map"],
      included: ["Guide", "Spray paint session", "Studio entry"],
      toBring: ["Comfy shoes", "Camera"],
      meetingPoint: "Miradouro da Graça",
      popularity: 170, viewCount: 1150, hours: [10, 16],
    },
    {
      key: "kayak", host: "kai", title: "Mangrove Kayak & Eco Tour",
      tagline: "Paddle silent channels where herons outnumber people.",
      description:
        "Ten minutes from the tourist coast there's a labyrinth of mangroves where the only sounds are your paddle and the birds. This 3-hour guided paddle floats you through channels at high tide, past jumping mudskippers, roosting herons and — if we're lucky — baby blacktip reef sharks in the shallows. Your guide is a marine biologist who grew up fishing these waters. Stable double kayaks, dry bags for phones, and a swim stop at a sandbar on the way back.",
      category: "adventure", tags: ["adventure", "wellness", "photography"], city: "Bali", jitter: [-0.015, 0.02],
      price: 49, durationMins: 180, maxGuests: 10, groups: ["9"], imgN: 4,
      highlights: ["Marine biologist guide", "Stable double kayaks", "Sandbar swim stop", "Wildlife spotting sheet"],
      included: ["Kayak & paddle", "Dry bag", "Life vest", "Water & fruit"],
      toBring: ["Swimwear", "Reef-safe sunscreen", "Water shoes"],
      meetingPoint: "Tahura Ngurah Rai Mangrove Gate",
      popularity: 130, viewCount: 890, hours: [8, 14],
    },
    {
      key: "pasta", host: "sofia", title: "Pasta Nonna: Hands-On Cooking Class",
      tagline: "Flour, eggs, and the secret to silky tagliatelle.",
      description:
        "Nonna Rosa's grandson opens the family kitchen for one hands-on class: you'll knead, roll and cut tagliatelle and shape ricotta ravioli entirely by hand — the way it's been done here for four generations. While the sauce simmers, local wine pours and Rosa's stories flow (translated by your host). Then we eat what we made, together, at one long table. You leave with flour on your hands, a full belly, and recipes on your phone that actually work at home.",
      category: "food", tags: ["cooking", "foodie", "wine", "crafts"], city: "Barcelona", jitter: [0.003, -0.005],
      price: 79, durationMins: 210, maxGuests: 8, groups: ["10"], imgN: 4,
      highlights: ["Make 2 pasta shapes by hand", "Generational family recipes", "Wine pairing while cooking", "Full lunch with your creation"],
      included: ["All ingredients", "Wine & coffee", "Apron", "Recipe booklet"],
      toBring: ["Your appetite"],
      meetingPoint: "Carrer d'Avinyó 21, El Born",
      featured: true, popularity: 300, viewCount: 2670, hours: [11, 17],
    },
    {
      key: "jazz", host: "leo", title: "Basement Jazz: Live Sessions",
      tagline: "A 40-seat basement where the city's best players rehearse history.",
      description:
        "No stage lights, no cover-band standards — just a brick basement where working musicians run the sessions they actually want to play. Tonight's rotation has included players from three continents. We hold 12 seats for VYBE guests at the front tables, with a welcome pour of bourbon or mint tea and a host who explains what you're hearing (gently — jazz snobs are banned). Between sets, the musicians come sit with the audience. It's the closest thing to a 1950s session that still exists.",
      category: "music", tags: ["jazz", "music", "culture", "nightlife"], city: "New York", jitter: [-0.006, 0.004],
      price: 55, durationMins: 150, maxGuests: 12, groups: ["11"], imgN: 4,
      highlights: ["Two live sets", "Front-table seats reserved", "Welcome drink", "Musicians sit with the crowd"],
      included: ["Entry & reserved seat", "1 drink", "Host intro to the music"],
      toBring: ["Listening ears"],
      meetingPoint: "Basement entrance on Perry St — look for the blue lamp",
      popularity: 200, viewCount: 1560, hours: [20, 21],
    },
    {
      key: "yoga", host: "aurora", title: "Beach Yoga & Breathwork",
      tagline: "Salute the sunrise with sand under your mat and sea in your ears.",
      description:
        "An hour of slow-flow yoga timed to the sunrise, led by Aurora's certified teachers, followed by 20 minutes of guided breathwork that reliably leaves people glassy-eyed and smiling. Mats provided — set on soft sand just above the tide line, with the sound design done by the ocean itself. All levels welcome: our teachers give three versions of every pose, and nobody is watching you do it wrong. Stay after for free ginger shots and the best small-talk of your week.",
      category: "wellness", tags: ["yoga", "wellness", "adventure"], city: "Bali", jitter: [0.008, -0.012],
      price: 29, durationMins: 90, maxGuests: 15, groups: ["12"], imgN: 4,
      highlights: ["Sunrise-timed flow", "Guided breathwork", "All levels, 3 pose options", "Free ginger shots after"],
      included: ["Yoga mat", "Certified instructor", "Ginger shot"],
      toBring: ["Swimwear under clothes", "Sunglasses"],
      meetingPoint: "Berawa Beach, north entrance",
      popularity: 220, viewCount: 1780, hours: [6, 7],
    },
    {
      key: "photowalk", host: "rania", title: "Golden Hour Photo Walk",
      tagline: "Steal the city's best light with a pro photographer at your side.",
      description:
        "Two hours, one photographer, and a route planned around where the light lands at this exact time of year. You'll shoot neon backstreets, rooftop silhouettes and river reflections while Rania coaches composition, light and phone-camera tricks live. Any camera works — most guests bring just their phone and leave with photos that look like travel magazines. We finish at a rooftop café to review the best shots together over cold drinks (included).",
      category: "learn", tags: ["photography", "culture", "adventure"], city: "Tokyo", jitter: [0.005, 0.007],
      price: 49, durationMins: 120, maxGuests: 8, groups: ["13"], imgN: 4,
      highlights: ["Route planned around the light", "Live coaching on any camera", "Rooftop review session", "Drinks included"],
      included: ["Pro photographer guide", "1 drink at review café", "Editing tips sheet"],
      toBring: ["Phone or camera", "Full battery!"],
      meetingPoint: "Shinjuku South Exit, station clock",
      popularity: 140, viewCount: 970, hours: [17, 18],
    },
    {
      key: "cocktails", host: "leo", title: "Craft Cocktails 101",
      tagline: "Three signature drinks, one speakeasy, endless bragging rights.",
      description:
        "Behind an unmarked door in the old quarter, a champion bartender teaches you to build three cocktails properly — a balanced sour, a stirred and silky old-fashioned, and one seasonal signature you'll never find on a menu. You shake, stir, taste and adjust everything yourself, then take home a pocket recipe card. Between rounds, stories from a decade behind the world's best bars. Maximum 10 guests so everyone gets real shaker time, not a demonstration.",
      category: "nightlife", tags: ["nightlife", "foodie", "crafts"], city: "New York", jitter: [0.004, -0.009],
      price: 69, durationMins: 120, maxGuests: 10, groups: ["14"], imgN: 4,
      highlights: ["Make & drink 3 cocktails", "Champion bartender", "Pocket recipe cards", "Speakeasy setting"],
      included: ["All ingredients", "Snacks", "Recipe cards"],
      toBring: ["ID (21+)", "A designated driver if needed"],
      meetingPoint: "Unmarked door — address sent 24h before",
      popularity: 180, viewCount: 1320, hours: [19, 20],
    },
    {
      key: "hike", host: "rania", title: "Dawn Patrol Ridge Hike",
      tagline: "Beat the heat, catch the sunrise, earn the view.",
      description:
        "We start at 5 AM with headlamps and end above the clouds. This 3-hour ridge trail is the locals' favorite: moderate switchbacks, dramatic escarpment views, and a sunrise that fills the valley gold. Your host handles pace, safety and trail snacks — date and energy bars, plus strong cardamom coffee at the summit. Descend by 8:30 AM, back in the city before breakfast. Moderate fitness needed; poles provided for the descent.",
      category: "adventure", tags: ["hiking", "adventure", "photography", "wellness"], city: "Riyadh", jitter: [0.02, 0.015],
      price: 39, durationMins: 200, maxGuests: 12, groups: ["15"], imgN: 4,
      highlights: ["Sunrise above the escarpment", "Summit cardamom coffee", "Trekking poles provided", "Back before breakfast"],
      included: ["Guide", "Trail snacks & coffee", "Trekking poles", "Headlamps"],
      toBring: ["Trail shoes", "Layers (cold at dawn)", "2L water"],
      meetingPoint: "Trail head parking — map pin sent after booking",
      popularity: 160, viewCount: 1100, hours: [5],
    },
    {
      key: "gallery", host: "sofia", title: "After Hours at the Gallery",
      tagline: "A private gallery night with the curator — and wine.",
      description:
        "When the public leaves, the gallery belongs to us. The curator opens the current contemporary exhibition after hours: no crowds, no queues, just the art, the stories behind it, and the artist herself for a fireside Q&A. Wine and mezze flow through the evening. You'll see works that will never make it to the public show, and hear the debates behind each acquisition. For anyone who ever looked at modern art and thought 'I wish someone would just tell me' — this is that someone.",
      category: "arts", tags: ["culture", "street-art", "wine"], city: "Barcelona", jitter: [-0.007, 0.003],
      price: 49, durationMins: 120, maxGuests: 14, groups: ["16"], imgN: 4,
      highlights: ["Private after-hours access", "Curator-led tour", "Meet the artist Q&A", "Wine & mezze"],
      included: ["Entry", "Wine & mezze", "Curator tour"],
      toBring: ["Curiosity"],
      meetingPoint: "Gallery side entrance, Carrer de Montcada",
      popularity: 120, viewCount: 760, hours: [19],
    },
    {
      key: "souk", host: "rania", title: "Souk Stories: Old Town Evening Walk",
      tagline: "Lanterns, legends and mint tea in the thousand-year-old medina.",
      description:
        "As the day cools, the old medina lights up — literally. This evening walk drifts through the souk at lantern hour: spice sellers who name smells before prices, carpet makers who've traded in the same stall for 60 years, and the hidden rooftop café where mint tea comes with the best terrace view in the city. Rania's family has traded here for generations; the stories are personal, not scripted. Includes tea and pastries at the rooftop finale.",
      category: "city", tags: ["culture", "foodie", "photography"], city: "Marrakech", jitter: [0.003, -0.004],
      price: 29, durationMins: 150, maxGuests: 10, groups: ["17"], imgN: 4,
      highlights: ["Medina at lantern hour", "Family-trader stories", "Rooftop mint tea finale", "Haggling masterclass"],
      included: ["Guide", "Mint tea & pastries", "Souk map"],
      toBring: ["Small cash for souvenirs", "Comfy shoes"],
      meetingPoint: "Jemaa el-Fnaa, café clocktower corner",
      featured: true, popularity: 230, viewCount: 1890, hours: [17, 18],
    },
    {
      key: "catamaran", host: "maya", title: "Sunset Catamaran Social",
      tagline: "Champagne on deck, skyline behind, dolphins if we're lucky.",
      description:
        "A 3-hour social sail on a 60-foot catamaran with space to breathe — max 20 guests on a boat built for 40. We depart an hour before sunset, cruise past the marina and the palm-shaped island, then anchor at the calm side for swimming, paddleboarding and the bar opening. The crew grills fresh catch as the sky performs. The vibe is 'friend's birthday party' not 'tourist cruise': name tags optional, dancing on deck inevitable.",
      category: "city", tags: ["adventure", "nightlife", "party"], city: "Dubai", jitter: [-0.02, 0.015],
      price: 95, durationMins: 180, maxGuests: 20, groups: ["19"], imgN: 4,
      highlights: ["Anchor stop for swimming", "Fresh grill & open bar", "Paddleboards on board", "Dolphin sightings common"],
      included: ["Open bar", "Fresh grill dinner", "Swim & paddle gear", "Crew"],
      toBring: ["Swimwear", "Light layer", "Sunscreen"],
      meetingPoint: "Marina Pontoon B, Gate 3",
      popularity: 270, viewCount: 2450, hours: [16, 17],
    },
    {
      key: "festival", host: "leo", title: "Beat District: Pre-Party Mixer",
      tagline: "Warm up for the city's festival weekend with the people who'll be there.",
      description:
        "The night before the city's big festival weekend, we take over a record-shop-turned-lounge: three DJs testing exactly the sets you'll hear tomorrow, free-flowing street food stalls, and a room engineered for meeting people — color-coded wristbands by music taste, dueling pinball, and a dance floor that starts slow and gets stupid. One drink free, second drink prices like it's still 2019. Come alone or with the crew; you'll leave with the whole weekend's plans sorted.",
      category: "music", tags: ["music", "party", "nightlife"], city: "Barcelona", jitter: [0.006, 0.002],
      price: 35, durationMins: 210, maxGuests: 30, groups: ["20"], imgN: 4,
      highlights: ["3 DJs testing festival sets", "Street food included", "Music-taste wristbands", "Pinball tournament"],
      included: ["Entry", "1 free drink", "Street food", "Vinyl listening corner"],
      toBring: ["Festival outfit for the weekend"],
      meetingPoint: "Discòmania Records, Carrer del Rec 12",
      popularity: 210, viewCount: 1650, hours: [21],
    },
    {
      key: "vinyl-pending", host: "leo", title: "Underground Vinyl Listening Night",
      tagline: "First pressings on a proper hi-fi, with the collectors who hunt them.",
      description:
        "A slow, deep-listening evening for people who think music deserves better speakers. Three collector-hosts each bring a first pressing with a story — where they found it, what it cost, why it matters. We listen start to finish on a full analog rig, lights low, phones in a basket. Between sides: natural wine and conversation. It's the anti-club: 15 seats, three hours, zero background music.",
      category: "music", tags: ["music", "culture", "wine"], city: "Barcelona", jitter: [-0.003, -0.007],
      price: 45, durationMins: 180, maxGuests: 15, groups: ["11"], imgN: 3, imgN2: undefined as never,
      highlights: ["Three first pressings", "Full analog hi-fi", "Natural wine pairings", "Phones-in-basket rule"],
      included: ["Listening session", "2 natural wines", "Collector notes"],
      toBring: ["A record to share if you have one"],
      meetingPoint: "Discòmania Records, back room",
      popularity: 40, viewCount: 120, hours: [20],
    } as unknown as ExpDef,
  ];

  // second pending experience (for admin queue)
  const pendingDefs = [
    {
      key: "pearl-pending", host: "rania" as const, title: "Pearl Divers: Heritage Sail",
      tagline: "Sail the old pearl route with descendants of the crews.",
      description:
        "A half-day traditional dhow sail tracing the pearling routes that built the Gulf. Descendants of pearl-diving families demonstrate free-diving breath techniques, tell the songs of the crews, and pass round pearls at various grades so you learn to judge them like a merchant. Includes a proper Gulf lunch aboard and a swim stop in a cove the charts still mark wrong.",
      category: "city", tags: ["culture", "adventure", "foodie"], city: "Jeddah" as keyof typeof CITIES,
      jitter: [0.01, 0.02] as [number, number], price: 79, durationMins: 240, maxGuests: 12,
      groups: ["18"], imgN: 3,
      highlights: ["Traditional dhow sail", "Live pearl-grading demo", "Gulf lunch aboard", "Hidden cove swim"],
      included: ["Dhow sail", "Lunch", "Pearl demo", "Swim stop"],
      toBring: ["Swimwear", "Sun hat"],
      meetingPoint: "Corniche Pier 4",
      popularity: 30, viewCount: 90, hours: [9],
    },
  ];

  // create experiences + availability
  const expMap: Record<string, { id: string; price: number; hostId: string; title: string }> = {};
  const slotIds: Record<string, string[]> = {};
  // per-experience registry of every created slot instant — the Availability
  // unique index is [experienceId, startAt]; the homepage-guarantee block
  // [R15-B] consults this registry and bumps collisions forward (see below).
  const usedByExp = new Map<string, Set<string>>();

  interface ExperienceDef {
    key: string;
    city: keyof typeof CITIES;
    host: keyof typeof hosts;
    title: string;
    tagline: string;
    description: string;
    category: string;
    tags: string[];
    price: number;
    durationMins: number;
    maxGuests: number;
    imgN: number;
    groups: string[];
    jitter: [number, number];
    meetingPoint?: string;
    highlights: string[];
    included: string[];
    toBring: string[];
    featured?: boolean;
    popularity: number;
    viewCount: number;
    hours: number[];
    [k: string]: unknown;
  }

  async function createExperience(def: ExperienceDef, status: string) {
    const city = CITIES[def.city];
    const imageList = def.groups.flatMap((g: string) => imgs(g, Math.ceil(def.imgN / def.groups.length) + 1, intBetween(0, 3))).slice(0, Math.max(4, def.imgN));
    const exp = await db.experience.create({
      data: {
        hostId: hosts[def.host].id,
        title: def.title,
        tagline: def.tagline,
        description: def.description,
        category: def.category,
        tags: JSON.stringify(def.tags),
        city: def.city,
        country: city.country,
        lat: city.lat + def.jitter[0],
        lng: city.lng + def.jitter[1],
        meetingPoint: def.meetingPoint,
        priceCents: def.price * 100, // [T2] integer cents; defs stay in wire dollars
        durationMins: def.durationMins,
        maxGuests: def.maxGuests,
        images: JSON.stringify(imageList),
        highlights: JSON.stringify(def.highlights),
        included: JSON.stringify(def.included),
        toBring: JSON.stringify(def.toBring),
        status,
        featured: !!def.featured && status === "APPROVED",
        popularity: def.popularity,
        viewCount: def.viewCount,
      },
    });
    expMap[def.key] = { id: exp.id, price: def.price, hostId: hosts[def.host].id, title: def.title };
    slotIds[def.key] = [];
    usedByExp.set(exp.id, new Set<string>());

    if (status === "APPROVED") {
      // upcoming slots: next 24 days, per preferred hours, every other day
      const created = new Set<string>();
      for (let day = 0; day < 24; day++) {
        for (const hour of def.hours) {
          if (day % 2 === 1 && hour === def.hours[1]) continue;
          const start = new Date();
          start.setDate(start.getDate() + day);
          start.setHours(hour, 0, 0, 0);
          if (start.getTime() < Date.now() + 2 * 3600_000) continue;
          const key = start.toISOString();
          if (created.has(key)) continue;
          created.add(key);
          const spotsTotal = def.maxGuests > 20 ? def.maxGuests : intBetween(6, Math.max(6, def.maxGuests));
          // [Data-honesty] future slots start unbooked — spotsLeft is derived
          // from real bookings only (the flows below decrement it as bookings
          // are created). Never invent phantom occupancy.
          const slot = await db.availability.create({
            data: { experienceId: exp.id, startAt: start, spotsTotal, spotsLeft: spotsTotal },
          });
          usedByExp.get(exp.id)!.add(start.toISOString());
          slotIds[def.key].push(slot.id);
        }
      }
    } else {
      // pending listings get slots too (they become visible on approval)
      for (let day = 2; day < 16; day += 3) {
        const start = new Date();
        start.setDate(start.getDate() + day);
        start.setHours(def.hours[0], 0, 0, 0);
        const slot = await db.availability.create({
          data: { experienceId: exp.id, startAt: start, spotsTotal: 8, spotsLeft: 8 },
        });
        usedByExp.get(exp.id)!.add(start.toISOString());
        slotIds[def.key].push(slot.id);
      }
    }
    return exp;
  }

  for (const def of expDefs) await createExperience(def, "APPROVED");
  for (const def of pendingDefs) await createExperience(def, "PENDING");
  console.log(`  experiences: ${await db.experience.count()}`);

  // ================= BOOKINGS + PAYMENTS + REVIEWS =================
  guests["demo@vybe.io"] = { id: demo.id, name: demo.name };

  // ---- [Data-honesty] review generation ----
  // The original 14-comment pool ("Hands down the best evening…",
  // "Booked it solo, left with six new friends…", etc.) was retired: it was
  // picked with no dedupe and no context, so the same text landed on
  // unrelated experiences. Its guest-voice style lives on in the fragment
  // banks below, but every generated text now (a) references concrete
  // details from THIS experience's real listing, (b) matches the review's
  // rating tone, and (c) is checked against a used-set so no two reviews in
  // the database ever share a text. Texts are number-free (no invented
  // statistics) and emoji-free.
  const reviewHooks: Record<string, string[]> = {
    // concrete details pulled from each listing's highlights/included/description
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

  // category fragment banks — every fragment embeds at least one per-
  // experience hook, which is what keeps texts unique and context-true
  const REVIEW_FRAGMENTS: Record<string, Record<"r3" | "r4" | "r5", string[]>> = {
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
  // fallback bank for any category not listed above
  REVIEW_FRAGMENTS.default = REVIEW_FRAGMENTS.city;

  // same rating distribution as the retired comment pool (9×5, 4×4, 1×3)
  const reviewRatingPool = [5, 5, 5, 4, 5, 4, 5, 5, 4, 5, 3, 5, 5, 4];
  const usedComments = new Set<string>();

  const reviewCtxByKey: Record<string, { category: string; city: string; hostFirst: string }> = {};
  for (const d of [...expDefs, ...pendingDefs] as unknown as { key: string; category: string; city: string; host: keyof typeof hosts }[]) {
    reviewCtxByKey[d.key] = { category: d.category, city: d.city, hostFirst: hosts[d.host].name.split(" ")[0] };
  }

  function reviewText(rating: number, key: string, category: string, city: string, hostFirst: string): string {
    const hooks = reviewHooks[key] ?? ["the whole setup", "the little extras"];
    const bank = REVIEW_FRAGMENTS[category] ?? REVIEW_FRAGMENTS.default;
    const toneBank = bank[rating <= 3 ? "r3" : rating === 4 ? "r4" : "r5"];
    for (let attempt = 0; attempt < toneBank.length * 2; attempt++) {
      const frag = toneBank[(attempt + Math.floor(rnd() * toneBank.length)) % toneBank.length];
      // rotating the hook order doubles the variant space per experience
      const [h1, h2] = attempt % 2 === 1 ? [hooks[1], hooks[0]] : [hooks[0], hooks[1]];
      const text = frag
        .replaceAll("{hook1}", h1)
        .replaceAll("{hook2}", h2)
        .replaceAll("{city}", city)
        .replaceAll("{host}", hostFirst);
      // hooks are lowercase noun phrases — re-capitalize sentence starts
      const capped = text
        .replace(/(^|[.!?]\s+)([a-z])/g, (_m, p, c) => p + c.toUpperCase());
      if (!usedComments.has(capped)) {
        usedComments.add(capped);
        return capped;
      }
    }
    // Unreachable in practice (every fragment embeds a per-experience hook);
    // fail loudly rather than ever emit a duplicate text.
    throw new Error(`[seed] could not generate a unique review text for experience ${key}`);
  }

  // completed bookings in the past
  const completedPlan: { key: string; guest: string; daysAgo: number; guests: number; noReview?: boolean }[] = [
    { key: "food-safari", guest: "demo@vybe.io", daysAgo: 6, guests: 2, noReview: true },
    { key: "rooftop", guest: "demo@vybe.io", daysAgo: 24, guests: 1 },
    { key: "food-safari", guest: "jordan@vybe.io", daysAgo: 38, guests: 2 },
    { key: "food-safari", guest: "elena@vybe.io", daysAgo: 21, guests: 3 },
    { key: "surf", guest: "marco@vybe.io", daysAgo: 30, guests: 2 },
    { key: "surf", guest: "priya@vybe.io", daysAgo: 12, guests: 1 },
    { key: "rooftop", guest: "sam@vybe.io", daysAgo: 17, guests: 4 },
    { key: "desert", guest: "jordan@vybe.io", daysAgo: 45, guests: 2 },
    { key: "wine", guest: "nina@vybe.io", daysAgo: 25, guests: 2 },
    { key: "salsa", guest: "sam@vybe.io", daysAgo: 9, guests: 3 },
    { key: "streetart", guest: "nina@vybe.io", daysAgo: 14, guests: 2 },
    { key: "pasta", guest: "priya@vybe.io", daysAgo: 19, guests: 2 },
    { key: "jazz", guest: "jordan@vybe.io", daysAgo: 33, guests: 1 },
    { key: "yoga", guest: "priya@vybe.io", daysAgo: 7, guests: 2 },
    { key: "photowalk", guest: "tariq@vybe.io", daysAgo: 28, guests: 1 },
    { key: "cocktails", guest: "sam@vybe.io", daysAgo: 11, guests: 2 },
    { key: "hike", guest: "tariq@vybe.io", daysAgo: 22, guests: 2 },
    { key: "gallery", guest: "nina@vybe.io", daysAgo: 16, guests: 2 },
    { key: "souk", guest: "elena@vybe.io", daysAgo: 20, guests: 3 },
    { key: "catamaran", guest: "elena@vybe.io", daysAgo: 5, guests: 2 },
    { key: "kayak", guest: "marco@vybe.io", daysAgo: 15, guests: 2 },
  ];

  let bookingIdx = 0;
  const seededReviewIds: string[] = [];
  for (const plan of completedPlan) {
    bookingIdx++;
    const exp = expMap[plan.key];
    const guestId = guests[plan.guest].id;
    const startAt = new Date();
    startAt.setDate(startAt.getDate() - plan.daysAgo);
    startAt.setHours(intBetween(9, 19), 0, 0, 0);
    const subtotalCents = exp.price * 100 * plan.guests; // [T2] exact integer cents
    const fee = Math.round(subtotalCents * SERVICE_FEE_RATE);
    const total = subtotalCents + fee;
    const hostId = exp.hostId;

    // [R5-A-8] past-slot occupancy must reconcile with the completed booking:
    // booked = spotsTotal - spotsLeft === plan.guests
    const extra = intBetween(2, 8);
    const slot = await db.availability.create({
      data: {
        experienceId: exp.id, startAt,
        spotsTotal: plan.guests + extra,
        spotsLeft: extra,
        status: "OPEN",
      },
    });

    const ctx = reviewCtxByKey[plan.key];
    const rating = pick(reviewRatingPool);
    const comment = reviewText(rating, plan.key, ctx.category, ctx.city, ctx.hostFirst);
    const booking = await db.booking.create({
      data: {
        code: bookingCode(), guestId, hostId, experienceId: exp.id,
        availabilityId: slot.id, guests: plan.guests,
        unitPriceCents: exp.price * 100, subtotalCents, serviceFeeCents: fee, totalCents: total,
        status: "COMPLETED", idempotencyKey: `seed-${bookingIdx}`,
        createdAt: new Date(startAt.getTime() - 6 * 86400_000),
      },
    });
    await db.payment.create({
      data: {
        bookingId: booking.id, userId: guestId, amountCents: total,
        cardBrand: pick(["Visa", "Mastercard"]), cardLast4: String(intBetween(1000, 9999)),
        transactionId: `txn_seed_${bookingIdx}`, status: "PAID",
        createdAt: new Date(startAt.getTime() - 6 * 86400_000),
      },
    });
    if (!plan.noReview) {
      const review = await db.review.create({
        data: {
          bookingId: booking.id, experienceId: exp.id, authorId: guestId,
          rating, comment,
          createdAt: new Date(startAt.getTime() + 86400_000),
        },
      });
      seededReviewIds.push(review.id);
    }
    // reflect bookingCount
    await db.experience.update({ where: { id: exp.id }, data: { bookingCount: { increment: 1 } } });
  }

  // upcoming confirmed bookings
  const upcomingPlan = [
    { key: "food-safari", guest: "demo@vybe.io", inDays: 2, guests: 2 },
    { key: "rooftop", guest: "demo@vybe.io", inDays: 5, guests: 1 },
    { key: "desert", guest: "jordan@vybe.io", inDays: 3, guests: 2 },
    { key: "surf", guest: "marco@vybe.io", inDays: 4, guests: 2 },
    { key: "pasta", guest: "priya@vybe.io", inDays: 6, guests: 2 },
    { key: "salsa", guest: "sam@vybe.io", inDays: 1, guests: 3 },
    { key: "yoga", guest: "elena@vybe.io", inDays: 1, guests: 2 },
    { key: "catamaran", guest: "tariq@vybe.io", inDays: 8, guests: 2 },
    { key: "hike", guest: "jordan@vybe.io", inDays: 2, guests: 1 },
    { key: "souk", guest: "nina@vybe.io", inDays: 7, guests: 2 },
  ];
  for (const plan of upcomingPlan) {
    bookingIdx++;
    const exp = expMap[plan.key];
    const guestId = guests[plan.guest].id;
    const slots = slotIds[plan.key];
    if (!slots || slots.length === 0) continue;
    const slotId = slots[Math.min(1, slots.length - 1)]; // near-future slot
    const slot = await db.availability.findUnique({ where: { id: slotId } });
    if (!slot || slot.spotsLeft < plan.guests) continue;
    const subtotalCents = exp.price * 100 * plan.guests; // [T2] exact integer cents
    const fee = Math.round(subtotalCents * SERVICE_FEE_RATE);
    const total = subtotalCents + fee;

    const booking = await db.booking.create({
      data: {
        code: bookingCode(), guestId, hostId: exp.hostId, experienceId: exp.id,
        availabilityId: slotId, guests: plan.guests,
        unitPriceCents: exp.price * 100, subtotalCents, serviceFeeCents: fee, totalCents: total,
        status: "CONFIRMED", idempotencyKey: `seed-${bookingIdx}`,
        createdAt: new Date(Date.now() - intBetween(1, 5) * 86400_000),
      },
    });
    await db.payment.create({
      data: {
        bookingId: booking.id, userId: guestId, amountCents: total,
        cardBrand: pick(["Visa", "Mastercard"]), cardLast4: String(intBetween(1000, 9999)),
        transactionId: `txn_seed_${bookingIdx}`, status: "PAID",
      },
    });
    await db.availability.update({
      where: { id: slotId },
      data: { spotsLeft: { decrement: plan.guests }, ...(slot.spotsLeft - plan.guests === 0 ? { status: "FULL" } : {}) },
    });
    await db.experience.update({ where: { id: exp.id }, data: { bookingCount: { increment: 1 } } });

    await db.notification.create({
      data: {
        userId: guestId, type: "BOOKING_CONFIRMED", title: "You're going!",
        body: `Booking ${booking.code} confirmed for "${exp.title}".`,
        read: rnd() < 0.5,
      },
    });
    await db.notification.create({
      data: {
        userId: exp.hostId, type: "NEW_BOOKING", title: "New booking received",
        body: `A guest booked ${plan.guests} spot(s) for "${exp.title}".`,
        read: rnd() < 0.6,
      },
    });
  }

  // one cancelled booking with full refund (for trips UI)
  bookingIdx++;
  {
    const exp = expMap["cocktails"];
    const guestId = guests["marco@vybe.io"].id;
    const subtotalCents = exp.price * 100 * 2; // [T2] exact integer cents
    const fee = Math.round(subtotalCents * SERVICE_FEE_RATE);
    const total = subtotalCents + fee;
    // [Data-honesty] the only booking here is CANCELLED, so the slot counts
    // as unbooked — occupancy must stay full, never phantom-partial.
    const slot = await db.availability.create({
      data: { experienceId: exp.id, startAt: new Date(Date.now() + 10 * 86400_000), spotsTotal: 8, spotsLeft: 8 },
    });
    usedByExp.get(exp.id)?.add(new Date(Date.now() + 10 * 86400_000).toISOString());
    const booking = await db.booking.create({
      data: {
        code: bookingCode(), guestId, hostId: exp.hostId, experienceId: exp.id,
        availabilityId: slot.id, guests: 2, unitPriceCents: exp.price * 100, subtotalCents,
        serviceFeeCents: fee, totalCents: total, status: "CANCELLED",
        refundCents: total, idempotencyKey: `seed-${bookingIdx}`,
        createdAt: new Date(Date.now() - 3 * 86400_000),
        cancelledAt: new Date(Date.now() - 2 * 86400_000),
        cancelReason: "Change of travel plans",
      },
    });
    await db.payment.create({
      data: {
        bookingId: booking.id, userId: guestId, amountCents: total,
        cardBrand: "Visa", cardLast4: "4242", transactionId: `txn_seed_${bookingIdx}`,
        status: "REFUNDED", refundCents: total,
      },
    });
  }

  // ================= HOMEPAGE SLOT GUARANTEES [R15-B] =================
  // The generic generator above skips any slot starting within 2h of the
  // seed run, so a fresh DB seeded in the afternoon or evening would leave
  // the homepage "What's happening today?" and "This weekend" sections empty
  // (they are fed by GET /api/experiences?dateFrom=..&dateTo=.., which needs
  // OPEN slots with spotsLeft > 0 inside the requested window). This block
  // deterministically backfills, relative to seed-run time and the LOCAL
  // timezone:
  //   TODAY   — 8 APPROVED experiences with an OPEN slot later today,
  //             spread across daytime and evening hours
  //   WEEKEND — 8 APPROVED experiences (4 of them featured) with OPEN slots
  //             between the upcoming Friday 00:00 and Sunday 23:59 local;
  //             when the seed runs ON a Fri/Sat/Sun the window opens at run
  //             time, so only still-future weekend times are created.
  // All guaranteed slots sit at :30 past the hour while the generic
  // generator only ever creates whole-hour slots; the remaining collision
  // surface (two plans touching the same experience inside today's window on
  // Fri/Sat/Sun, or expired candidates collapsing onto the shared fallback
  // instant) is closed by the usedByExp registry — a colliding candidate is
  // bumped forward in 7-minute steps until its instant is unique for that
  // experience, which also keeps it inside the same hour/window it was
  // chosen to fill.
  {
    const nowRef = new Date();

    /** local day/hour helper: `dayOffset` days from now at `hour`:30:00 */
    const atHalfPast = (dayOffset: number, hour: number): Date => {
      const t = new Date(nowRef);
      t.setDate(t.getDate() + dayOffset);
      t.setHours(hour, 30, 0, 0);
      return t;
    };

    /** keep a candidate if it is comfortably in the future; otherwise fall
     *  back to ~31 min from now, clamped to 23:59 of the candidate's day so
     *  the slot always stays inside the day/window it is meant to fill */
    const futureOrFallback = (t: Date): Date => {
      if (t.getTime() > nowRef.getTime() + 20 * 60_000) return t;
      const late = new Date(nowRef.getTime() + 31 * 60_000);
      late.setSeconds(0, 0);
      const sameDay =
        late.getDate() === t.getDate() && late.getMonth() === t.getMonth();
      return sameDay
        ? late
        : new Date(t.getFullYear(), t.getMonth(), t.getDate(), 23, 59, 0, 0);
    };

    const homepageSlots: { expKey: string; startAt: Date }[] = [];

    // ---- TODAY: morning through late night ----
    const todayPlan: [string, number][] = [
      ["surf", 6], // early morning
      ["streetart", 10], // late morning
      ["pottery", 15], // afternoon
      ["rooftop", 17], // golden hour
      ["wine", 18], // early evening
      ["food-safari", 19], // evening
      ["cocktails", 20], // night
      ["jazz", 21], // late night
    ];
    for (const [key, hour] of todayPlan)
      homepageSlots.push({ expKey: key, startAt: futureOrFallback(atHalfPast(0, hour)) });

    // ---- WEEKEND: the upcoming Fri-Sun window (runs ON the weekend start
    // at run time, so only still-future weekend days contribute slots) ----
    const dow = nowRef.getDay(); // 0 = Sunday .. 6 = Saturday
    const weekendDayOffsets: number[] =
      dow === 0
        ? [0] // today is Sunday — the window is today only
        : dow === 6
          ? [0, 1] // today is Saturday — today + tomorrow
          : dow === 5
            ? [0, 1, 2] // today is Friday — Fri/Sat/Sun
            : (() => {
              const fri = (5 - dow + 7) % 7; // days until upcoming Friday
              return [fri, fri + 1, fri + 2];
            })();
    const weekendPlan: [string, number][] = [
      ["surf", 7], // featured
      ["desert", 16], // featured
      ["rooftop", 18], // featured
      ["food-safari", 20], // featured
      ["pottery", 15],
      ["wine", 18],
      ["salsa", 21],
      ["jazz", 20],
    ];
    for (const [key, hour] of weekendPlan) {
      // first still-future candidate across the window's days; if every
      // candidate already passed (only possible on the window's final
      // evening), the fallback keeps the slot inside the window
      const candidates = weekendDayOffsets.map((d) => atHalfPast(d, hour));
      const usable = candidates.find((t) => t.getTime() > nowRef.getTime() + 20 * 60_000);
      homepageSlots.push({
        expKey: key,
        startAt: usable ?? futureOrFallback(candidates[candidates.length - 1]),
      });
    }

    for (const s of homepageSlots) {
      const exp = expMap[s.expKey];
      if (!exp) continue;
      const used = usedByExp.get(exp.id) ?? new Set<string>();
      let startAt = new Date(s.startAt);
      while (used.has(startAt.toISOString()))
        startAt.setMinutes(startAt.getMinutes() + 7);
      used.add(startAt.toISOString());
      usedByExp.set(exp.id, used);
      const slot = await db.availability.create({
        data: { experienceId: exp.id, startAt, spotsTotal: 8, spotsLeft: 8 },
      });
      slotIds[s.expKey].push(slot.id);
    }
    console.log(`  homepage slot guarantees: ${homepageSlots.length} slots (today + weekend)`);
  }

  // ---- recompute ratings ----
  for (const key of Object.keys(expMap)) {
    const agg = await db.review.aggregate({
      where: { experienceId: expMap[key].id },
      _avg: { rating: true }, _count: true,
    });
    if (agg._count > 0) {
      await db.experience.update({
        where: { id: expMap[key].id },
        data: { rating: Math.round((agg._avg.rating || 0) * 10) / 10, reviewCount: agg._count },
      });
    }
  }
  for (const h of Object.values(hosts)) {
    const reviews = await db.review.findMany({
      where: { experience: { hostId: h.id } }, select: { rating: true },
    });
    if (reviews.length > 0) {
      const avg = reviews.reduce((s, r) => s + r.rating, 0) / reviews.length;
      await db.user.update({
        where: { id: h.id },
        data: { rating: Math.round(avg * 10) / 10, reviewCount: reviews.length },
      });
    }
  }
  console.log(`  bookings: ${await db.booking.count()}, reviews: ${await db.review.count()}`);

  // ================= FAVORITES =================
  // [A2-1] favorites belong to real seeded users — pass ids, not emails
  for (const fav of [
    { user: demo.id, exp: expMap["catamaran"].id },
    { user: demo.id, exp: expMap["pottery"].id },
    { user: demo.id, exp: expMap["jazz"].id },
    { user: guests["jordan@vybe.io"].id, exp: expMap["hike"].id },
    { user: guests["nina@vybe.io"].id, exp: expMap["gallery"].id },
  ]) {
    const uid = fav.user;
    try {
      await db.favorite.create({ data: { userId: uid, experienceId: fav.exp } });
    } catch (err) {
      // duplicate favorite or missing row — surface it instead of swallowing
      console.error("[seed] favorite.create failed:", err);
    }
  }

  // ================= CONVERSATIONS =================
  const convo1 = await db.conversation.create({
    data: { userAId: [demo.id, maya.id].sort()[0], userBId: [demo.id, maya.id].sort()[1], experienceId: expMap["food-safari"].id, lastMessageAt: new Date(Date.now() - 2 * 3600_000) },
  });
  await db.message.createMany({
    data: [
      { conversationId: convo1.id, senderId: demo.id, body: "Hi Maya! So excited for Friday — any chance we could get one vegetarian stop swapped in?", createdAt: new Date(Date.now() - 5 * 3600_000) },
      { conversationId: convo1.id, senderId: maya.id, body: "Hey Alex! Absolutely — stall #3 has amazing veg samosas. I'll arrange extra for you both!", createdAt: new Date(Date.now() - 4.5 * 3600_000) },
      { conversationId: convo1.id, senderId: demo.id, body: "You're the best. See you at Al Rigga exit 2!", createdAt: new Date(Date.now() - 2 * 3600_000) },
    ],
  });

  const convo2 = await db.conversation.create({
    data: { userAId: [demo.id, leo.id].sort()[0], userBId: [demo.id, leo.id].sort()[1], experienceId: expMap["rooftop"].id, lastMessageAt: new Date(Date.now() - 26 * 3600_000) },
  });
  await db.message.createMany({
    data: [
      { conversationId: convo2.id, senderId: leo.id, body: "Golden hour hits around 6:20 this week — come 15 min early for the best table shots.", createdAt: new Date(Date.now() - 26 * 3600_000) },
    ],
  });

  // ================= COMMUNITIES =================
  const communityDefs = [
    { name: "Dubai Foodies", icon: "🍜", description: "Where to eat, what's new, and who's hosting dinner. From karak runs to tasting menus — if it's delicious and in Dubai, we're already there.", tags: ["foodie", "coffee", "cooking"] },
    { name: "Sunset Surfers", icon: "🏄", description: "Dawn patrol coordination, board swaps, and beach cleanups. All levels — kooks welcome, egos are not.", tags: ["surf", "adventure", "wellness"] },
    { name: "Art Hunters", icon: "🎨", description: "Gallery openings, street art hunts, studio crawls. We photograph walls before they're repainted and argue about what art is.", tags: ["street-art", "culture", "photography"] },
    { name: "Riyadh Run & Hike Club", icon: "👟", description: "Saturday trail runs, Thursday ridge hikes, and flat-white debriefs after. Pace doesn't matter, showing up does.", tags: ["hiking", "adventure", "wellness"] },
    { name: "Midnight Oud", icon: "🎶", description: "Live music scouting and concert crews. Jazz basements, rooftop sets, festival squads — we find the rooms with the best sound.", tags: ["music", "nightlife", "party"] },
    { name: "Slow Sunday Wellness", icon: "🧘", description: "Sunrise yoga, breathwork circles, sound baths and chai afterwards. The softest corner of VYBE.", tags: ["yoga", "wellness"] },
    { name: "Shutter & Soul", icon: "📷", description: "Golden hour photo walks, darkroom nights, and phone-photography challenges. Every skill level, every camera.", tags: ["photography", "culture"] },
    { name: "Passport Social Club", icon: "🌍", description: "Expats, travelers and locals trading languages and weekend plans. Speak any language, belong instantly.", tags: ["culture", "nightlife"] },
  ];

  const allUsers = [demo, ...Object.values(guests), maya, leo, sofia, kai, aurora, rania, admin];
  for (const c of communityDefs) {
    const slug = c.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const community = await db.community.create({
      data: { name: c.name, slug, description: c.description, icon: c.icon, tags: JSON.stringify(c.tags) },
    });
    // memberships — count what actually got created so memberCount matches
    const memberPool = allUsers.filter(() => rnd() < 0.55);
    const members = memberPool.length > 3 ? memberPool : [demo, maya, leo];
    let membershipsCreated = 0;
    for (const m of members) {
      try {
        await db.communityMembership.create({ data: { userId: m.id, communityId: community.id } });
        membershipsCreated++;
      } catch {
        // duplicate membership — not counted
      }
    }
    await db.community.update({ where: { id: community.id }, data: { memberCount: membershipsCreated } });

    // posts
    const postBodies = [
      "Just came back from the food safari — stall #4 is doing something UNREAL with saffron ice cream. Posting the location in the thread.",
      "Anyone up for a sunrise session this weekend? Two spots left in my car, coffee's on me.",
      "PSA: the gallery on the corner is free entry all month. Went yesterday, the photography wing is stunning.",
      "New here! Moved for work 2 weeks ago — this group already filled my calendar. Thank you all!",
      "Reminder: Thursday rooftop session has VYBE seats open. The DJ last week was ridiculous!",
      "Trail conditions report: ridge is clear, mornings are cool, the coffee truck is BACK at the trailhead.",
    ];
    const nPosts = intBetween(2, 3);
    for (let i = 0; i < nPosts; i++) {
      const author = members[intBetween(0, members.length - 1)];
      const likeCount = intBetween(2, 28);
      const likerOffset = intBetween(0, allUsers.length - 1);
      const post = await db.communityPost.create({
        data: {
          communityId: community.id, authorId: author.id,
          body: pick(postBodies), likes: likeCount,
          createdAt: new Date(Date.now() - intBetween(1, 10) * 86400_000),
        },
      });
      // real PostLike rows (deterministic rotation over all users) so the
      // `likes` counter always equals the number of PostLike rows
      const likers = new Set<string>();
      for (let k = 0; k < likeCount; k++) {
        likers.add(allUsers[(likerOffset + k) % allUsers.length].id);
      }
      await db.postLike.createMany({
        data: [...likers].map((userId) => ({ postId: post.id, userId })),
      });
      await db.communityPost.update({ where: { id: post.id }, data: { likes: likers.size } });
    }
  }
  console.log(`  communities: ${await db.community.count()}`);

  // ================= PAYOUTS =================
  await db.payout.create({
    // [Data-honesty] note derives from the payout's actual creation month —
    // a hardcoded month goes stale the moment this seed runs later in the year
    data: { hostId: maya.id, amountCents: 41250, status: "PAID", note: `Monthly payout — ${new Date(Date.now() - 30 * 86400_000).toLocaleString("en-US", { month: "long" })}`, createdAt: new Date(Date.now() - 30 * 86400_000), updatedAt: new Date(Date.now() - 28 * 86400_000) },
  });
  // [A2-2] Aurora's pending payout must stay below her actual earned balance
  await db.payout.create({
    data: { hostId: aurora.id, amountCents: 5000, status: "PENDING", note: "Requested via dashboard", createdAt: new Date(Date.now() - 2 * 86400_000) }, // [T2] $50.00 in cents — must stay below aurora's earned balance
  });

  // ================= REPORTS =================
  // [A2-13] reports must point at real, distinct targets so the moderation
  // queue looks sane — the REVIEW report references a seeded review
  await db.report.create({
    data: {
      reporterId: guests["priya@vybe.io"].id, targetType: "EXPERIENCE",
      targetId: expMap["catamaran"].id, reason: "misleading",
      details: "The listing says open bar included but the confirmation email says drinks cost extra. Confusing.",
    },
  });
  await db.report.create({
    data: {
      reporterId: guests["nina@vybe.io"].id, targetType: "USER",
      targetId: guests["sam@vybe.io"].id, reason: "spam",
      details: "Keeps posting the same promo link in community chats.",
    },
  });
  await db.report.create({
    data: {
      reporterId: guests["marco@vybe.io"].id, targetType: "REVIEW",
      targetId: seededReviewIds[0] ?? "n/a-seed", reason: "other", details: "Old review that mentions a closed location.", status: "RESOLVED",
    },
  });

  // ================= DEMO USER NOTIFICATIONS =================
  await db.notification.createMany({
    data: [
      { userId: demo.id, type: "ADMIN", title: "Welcome to VYBE", body: "Your account is ready. Discover experiences, meet people, and make your city unforgettable.", createdAt: new Date(Date.now() - 9 * 86400_000) },
      { userId: demo.id, type: "BOOKING_CONFIRMED", title: "You're going!", body: "Midnight Street Food Safari confirmed for this week.", read: true, createdAt: new Date(Date.now() - 4 * 86400_000) },
      { userId: demo.id, type: "COMPLETION", title: "How was it?", body: "Midnight Street Food Safari — leave a review for the host.", createdAt: new Date(Date.now() - 1.2 * 86400_000) },
    ],
  });

  console.log("✅ Seed complete!");
  const counts = {
    users: await db.user.count(),
    experiences: await db.experience.count(),
    slots: await db.availability.count(),
    bookings: await db.booking.count(),
    reviews: await db.review.count(),
    communities: await db.community.count(),
    posts: await db.communityPost.count(),
    reports: await db.report.count(),
  };
  console.log(counts);
}

main()
  .catch((e) => {
    console.error("Seed failed:", e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
