# Vybe SEO keyword map (EN + AR)

**Important: search volumes are UNVERIFIED.** I had no keyword tool access (no Ahrefs, Semrush, Google Keyword Planner). Keywords below are hypotheses from the audit page map and general knowledge of how people search. Do not use any number from this file as fact. Priority is marked "High, Medium, Low" by expected intent and fit, not by volume.
All Arabic is **needs native review**. Real Arabic search behaviour (Gulf dialect words, spelling variants such as "فعاليات" vs "أنشطة") must be checked with a keyword tool before the titles are final.

Source of structure: page map in `docs/audit/copy-seo-marketing.md` section 5b. Locales: `/ar` and `/en`, with hreflang pairs and `x-default`.

## How to validate (before freezing)

1. Run each keyword through Google Keyword Planner or Ahrefs (Saudi Arabia, Arabic and English).
2. Check Google autocomplete in Arabic on a Saudi phone for Gulf phrasing.
3. Check the first search results page for each primary keyword: who ranks (Webook, Platinumlist, Airbnb, GetYourGuide, Visit Saudi, blogs).
4. Keep a column "Verified volume" and "Keyword difficulty". Fill after step 1.

## Page-type keyword map

### 1. Home

| | English | Arabic (needs native review) |
|---|---|---|
| Primary | things to do in saudi arabia | أنشطة في السعودية |
| Secondary | experiences in saudi arabia; book experiences gulf; small group activities saudi | تجارب في السعودية؛ حجز تجارب؛ أماكن وأنشطة في الرياض |
| Intent | Browse, brand, entry | Browse, brand |
| Title template | Things to do in Saudi Arabia and the Gulf \| Vybe | أنشطة وتجارب في السعودية والخليج \| Vybe |
| Meta template | Book small-group experiences led by locals in {top3cities}. Meet people, join communities, or host your own. Pay in SAR. | احجز تجارب بمجموعات صغيرة مع مضيفين محليين في {top3cities}. تعرّف على أشخاص جدد أو استضف تجربتك. الدفع بالريال. |
| H1 | Small-group experiences, led by locals | تجارب بمجموعات صغيرة، يقودها أهل المدينة |
| Links out to | Each city page, categories index, host page, how it works | Same |
| Verified volume | UNVERIFIED | UNVERIFIED |

### 2. City pages (`/[locale]/[city]`): main SEO workhorse

| | English | Arabic (needs native review) |
|---|---|---|
| Primary | things to do in {city} | أنشطة في {city} |
| Secondary | {city} activities; what to do in {city} this weekend; {city} experiences; things to do in {city} with friends | فعاليات في {city}؛ وش أسوي في {city}؛ أماكن للخروج في {city}؛ أنشطة {city} نهاية الأسبوع |
| Long-tail | things to do in {city} tonight; family activities in {city}; {city} workshops | أنشطة عائلية في {city}؛ ورش عمل في {city} |
| Cities (assumption) | Riyadh, Jeddah, Al Khobar, Dammam, Dubai, Abu Dhabi, Doha (opens by launch sequence) | الرياض، جدة، الخبر، الدمام، دبي، أبوظبي، الدوحة |
| Title template | {n}+ things to do in {city} \| Vybe | {n}+ أنشطة وتجارب في {city} \| Vybe |
| Meta template | Small-group experiences in {city}: {topCategories}. From {minPrice}. Led by local hosts. | تجارب بمجموعات صغيرة في {city}: {topCategories}. ابتداءً من {minPrice}. يقودها مضيفون محليون. |
| Content blocks | Top experiences, this weekend (Fri and Sat), categories in city, hosts, city FAQ | Same |
| Schema | ItemList, BreadcrumbList, FAQPage | Same |
| Rule | Index only when at least 3 live experiences; else noindex | Same |

Note: "{n}+" and "from {minPrice}" use real data. Hide the number if the count is small.

### 3. Category pages

Two levels: category across the Gulf (`/categories/[category]`) and city x category (`/[city]/[category]`).

| Category (assumption) | EN primary | AR primary (needs native review) | EN secondary | AR secondary |
|---|---|---|---|---|
| Cooking and food | cooking classes in {city} | دورات طبخ في {city} | food experiences {city}; arabic coffee tasting; culinary workshops | ورش طبخ؛ تذوق قهوة عربية؛ تجارب طعام |
| Arts and crafts | art workshops in {city} | ورش فنية في {city} | pottery class {city}; calligraphy class {city}; craft workshops | دورة خط عربي؛ ورشة فخار؛ ورش حرف |
| Outdoors and adventure | outdoor activities in {city} | أنشطة خارجية في {city} | desert experiences {city}; hiking {city}; stargazing | رحلات برية؛ مشي جبلي؛ مراقبة النجوم |
| Wellness and fitness | fitness classes in {city} | حصص لياقة في {city} | yoga {city}; wellness workshops; running clubs | يوغا؛ نادي جري؛ ورش عافية |
| Music and culture | cultural experiences in {city} | تجارب ثقافية في {city} | music workshops; heritage tours (small group) | ورش موسيقى؛ تجارب تراثية |
| Learning and workshops | workshops in {city} | ورش عمل في {city} | classes near me; language exchange {city} | دورات؛ ورش تعليمية |
| Social and games | social events in {city}; board game night {city} | لقاءات اجتماعية في {city}؛ أمسية ألعاب لوحية | meet new people {city}; friends activities {city} | تعارف في {city}؛ أنشطة مع الأصدقاء |

| | English | Arabic (needs native review) |
|---|---|---|
| Title (city x category) | {Category} in {city}: {n} experiences \| Vybe | {Category} في {city}: {n} تجربة \| Vybe |
| Title (category, Gulf) | {Category} experiences in Saudi Arabia and the Gulf \| Vybe | تجارب {category} في السعودية والخليج \| Vybe |
| Meta (city x category) | Book {category} experiences in {city} with local hosts. Small groups, from {minPrice}. | احجز تجارب {category} في {city} مع مضيفين محليين. مجموعات صغيرة، ابتداءً من {minPrice}. |
| Meta (category, Gulf) | Discover {category} experiences hosted by locals in {cities}. Small groups. | اكتشف تجارب {category} يقودها مضيفون محليون في {cities}. مجموعات صغيرة. |
| Rule | Index when at least 3 live experiences | Same |
| Schema | ItemList, BreadcrumbList | Same |

Avoid keywords tied to alcohol, nightclubs or dating. Do not target "near me" phrases as primary (location-dependent, weak on static pages).

### 4. Listing (experience detail) template

| | English | Arabic (needs native review) |
|---|---|---|
| Primary | {experience title} {city} | {عنوان التجربة} {city} |
| Secondary | {category} {city}; book {title}; {host name} {city} | {الفئة} {city}؛ احجز {العنوان} |
| Title template | {title} in {city} \| from {price} \| Vybe | {title} في {city} \| ابتداءً من {price} \| Vybe |
| Meta template | {oneLine} {duration}, up to {maxGuests} guests, hosted by {host} in {city}. From {price} per person. | {oneLine} {duration}، حتى {maxGuests} ضيوف، يقودها {host} في {city}. ابتداءً من {price} للشخص. |
| H1 | {title} | {title} |
| Host rule | Host writes a plain, specific title with a place name and activity (guide in host onboarding). Bad: "Amazing night". Good: "Pottery for beginners in Al Olaya". | Same |
| Schema | Product + Offer (SAR), AggregateRating only when real reviews exist, BreadcrumbList. Per-page OG image | Same |
| Images | Alt text from host captions (not just title) | Same |
| Removed experience | Return 410 and link to the city page | Same |

### 5. Host page (`/[locale]/host`) and host guide

| | English | Arabic (needs native review) |
|---|---|---|
| Primary | become a host / host experiences saudi arabia | استضف تجربة / كن مضيفاً |
| Secondary | earn money hosting workshops; make money from a hobby saudi; host a class riyadh; side income saudi | دخل إضافي من هوايتك؛ اربح من ورش العمل؛ استضف ورشة في الرياض |
| Intent | Supply acquisition | Supply acquisition |
| Title | Host experiences and earn in Saudi Arabia \| Vybe | استضف تجارب واكسب في السعودية \| Vybe |
| Meta | List your experience for free, set your price and schedule, and get paid to your bank account. | أدرج تجربتك مجاناً، وحدّد سعرك ومواعيدك، واستلم أرباحك في حسابك البنكي. |
| Schema | FAQPage, HowTo |
| Guide page | `/host/guide` targets "how to host an experience", "host guide" |

Do not include earning claims or fee numbers until confirmed. Do not claim "earn thousands" or similar.

### 6. Other pages (short list)

| Page | EN primary | AR primary (needs native review) |
|---|---|---|
| How it works | how vybe works | كيف يعمل Vybe |
| Trust and safety | safe experiences saudi; is vybe safe | هل Vybe آمن؟ |
| Help | vybe help | مساعدة Vybe |
| Cancellation policy | vybe cancellation policy | سياسة الإلغاء في Vybe |
| Communities | communities to meet people {city} | مجتمعات للتعارف في {city} |
| Guides (later) | best things to do in {city} this weekend | أفضل أنشطة {city} نهاية الأسبوع |

Brand terms ("vybe", "Vybe app") are captured by the home page and About. Check the brand name for conflicts in search results before launch **[CONFIRM: search "vybe" in Arabic and English; many other products share the name]**.

## Internal-link plan

| From | Links to | Anchor text style | Why |
|---|---|---|---|
| Home | Top 3 city pages; categories index; host page; how it works | "Things to do in {city}", "Become a host" | Spread authority to workhorse pages |
| City page | Each city x category page; top 6 experiences; host page; neighbouring cities | "{Category} in {city}" | Cluster by topic |
| City x category page | Parent city page; parent category page; 6 to 12 experiences; related categories in same city | "All things to do in {city}" | Breadcrumb and cluster |
| Category page (Gulf) | City x category pages | "{Category} in {city}" | Cross-link |
| Experience page | City page; city x category page; host profile; 4 similar experiences (same city and category) | "More {category} in {city}" | Keep users and crawl depth |
| Host profile | Their experiences; city page | Host name, "{city}" | Entity page |
| Host page | How it works; host guide; help (hosting FAQs); trust page | "Host guide" | Conversion support |
| Help and trust | Cancellation policy; host page; contact | Natural text | Support |
| Footer (all pages) | Cities, categories, host, how it works, trust, help, legal, language switch | Plain | Sitewide |
| Language switch | Same page in the other locale (never to the home page) | "العربية" / "English" | hreflang support |

Rules:
- Every page is reachable in 3 clicks from home.
- No orphan pages. Keep breadcrumbs on all city, category and experience pages (with BreadcrumbList schema).
- Use real links (`<a href>`), not click handlers, so crawlers follow them.
- Filter, search and sort URLs: noindex, canonical to the clean page.
- Account, checkout and auth pages: noindex and blocked in robots.

## Technical SEO checklist (from the audit)

- Server-rendered HTML, one H1 per page, real titles and meta per locale.
- Canonical per page; hreflang pairs plus `x-default`; sitemap index split by type and locale with `lastmod`.
- `lang` and `dir` set per locale; Arabic font loaded.
- Open Graph image per experience (1200x630).
- Core Web Vitals budget as in the audit (LCP under 2.5 s on 4G mid-range Android).
- Real 404 and 410 status codes.
- Arabic URLs stay ASCII slugs; Arabic only in titles, H1 and body.

## Next actions

| Who | What | When |
|---|---|---|
| SEO or marketing lead | Get keyword tool access (Ahrefs or Semrush, or Keyword Planner) and fill "Verified volume" and "Difficulty" columns | Week 1 |
| Native Arabic editor | Check Gulf Arabic phrasing for each primary and secondary keyword; pick final spellings | Week 1 |
| Owner | Confirm cities for launch so city pages can be generated | Week 1 |
| Frontend | Build templates for title, meta, H1, schema, breadcrumbs, hreflang per page type | Sprint 1 to 2 |
| Content | Write the first 10 city FAQs and host-written title guide | Weeks 2 to 3 |
| Analyst | Set up Search Console (Arabic and English properties) and track impressions per page type | At launch |
