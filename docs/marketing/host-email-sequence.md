# Host email sequence (5 emails), EN + AR

Status: draft. **All Arabic is "needs native review".** Items marked **[CONFIRM]** need an owner decision. `{braces}` are merge fields.
Goal: turn a person who visited the host page into an approved host with a live listing and a first booking.
Audience: people who enter their email on `/host` (or start hosting but do not finish).
Sender: a named person on the team, not "no-reply". Reply-to is a real inbox. Sender name placeholder: `{senderName}` from Vybe.
Language: send in the language the person used on the site. Arabic emails are RTL.
Rules: one call to action per email. No fake urgency. No earnings promises. No numbers we cannot show. Include an unsubscribe link and company details in the footer (legal name, address, CR number: `{companyLegal}`).

## Sequence map

| # | Send | Trigger | Job | CTA |
|---|---|---|---|---|
| 1 | Day 0 | Host sign-up or email entered on host page | Welcome, set expectations | Start your listing |
| 2 | Day 2 | Listing not started | Remove fear: show what a good listing is | See the 5-minute checklist |
| 3 | Day 5 | Listing started but not submitted | Help finish | Finish your listing |
| 4 | Day 7 | Listing submitted | Tell what happens next, how review works | Get ready for guests (share kit) |
| 5 | Day 14 | Approved, no booking yet | Get the first booking | Share your link |

Skip rule: if the person completes the step, they skip to the next email in the right branch. Stop the sequence at the first booking and send the standard host booking email instead.

---

## Email 1: Welcome (Day 0)

**Subject EN:** Welcome to Vybe, {firstName}. Here is how hosting works
**Subject AR:** أهلاً بك في Vybe يا {firstName}. هكذا تعمل الاستضافة
**Preview EN:** List for free. You set the price and the schedule.
**Preview AR:** الإدراج مجاني. أنت تحدد السعر والمواعيد.

**Body EN**

Hi {firstName},

Thanks for your interest in hosting on Vybe.

Vybe is where people in {city} book small-group experiences with local hosts. You know something the city wants to learn. That is the whole idea.

Here is how it works:
- You describe your experience, set your price, group size and times.
- Our team reviews it within {reviewHours} hours. **[CONFIRM SLA]**
- Guests book and pay in SAR. We handle payments, bookings and messages.
- Your payout goes to your bank account. **[CONFIRM payout timing]**

It is free to list. We take a service fee of {fee}% only when you are booked. **[CONFIRM]**

It takes about 15 minutes to create your first listing. You can save and come back.

[Start your listing]

If you have a question, reply to this email. A real person reads it.

{senderName}
Vybe

**Body AR (needs native review)**

مرحباً {firstName}،

شكراً لاهتمامك بالاستضافة في Vybe.

Vybe هو المكان الذي يحجز فيه الناس في {city} تجارب بمجموعات صغيرة مع مضيفين محليين. عندك شيء تتقنه، والمدينة تتمنى تتعلمه. هذه هي الفكرة كلها.

هكذا تعمل الاستضافة:
- تصف تجربتك وتحدد السعر وعدد الضيوف والأوقات.
- يراجعها فريقنا خلال {reviewHours} ساعة.
- يحجز الضيوف ويدفعون بالريال، ونحن ندير الدفع والحجوزات والرسائل.
- تصلك أرباحك في حسابك البنكي.

الإدراج مجاني. نأخذ رسوم خدمة {fee}٪ فقط عند الحجز.

إنشاء تجربتك الأولى يأخذ حوالي ١٥ دقيقة. يمكنك الحفظ والعودة لاحقاً.

[ابدأ إدراج تجربتك]

إن كان عندك سؤال، ردّ على هذا البريد. يقرأه شخص حقيقي.

{senderName}
Vybe

**CTA:** Start your listing / ابدأ إدراج تجربتك → `/host/new?utm_source=email&utm_campaign=host_seq&utm_content=e1`

---

## Email 2: What a good listing looks like (Day 2, listing not started)

**Subject EN:** What makes a Vybe listing get booked
**Subject AR:** ما الذي يجعل تجربتك تُحجز على Vybe
**Preview EN:** Five things to get right. Five minutes to read.
**Preview AR:** خمسة أمور مهمة. تقرأها في خمس دقائق.

**Body EN**

Hi {firstName},

Not sure what to host? You do not need a big idea. Good first experiences are simple:
- a cooking session from your family recipe
- a small craft or calligraphy workshop
- a sunset walk you already love
- a board-game evening in a cafe
- a coffee tasting

Five things guests look for:
1. **Clear photos.** Real, bright, showing the activity. No stock photos.
2. **A plain title.** "Arabic coffee tasting in Diriyah" beats "Amazing experience".
3. **What is included.** Food, tools, a ride, nothing. Say it.
4. **A fair price and a small group.** You choose both.
5. **A safe, easy meeting place.** Say exactly where.

Some activities need a permit or license, such as food, transport or tourism. Please check what yours needs. **[CONFIRM with legal]**

[See the 5-minute checklist]

Not ready? Reply and tell me what you do. I can suggest a format.

{senderName}
Vybe

**Body AR (needs native review)**

مرحباً {firstName}،

لست متأكداً ماذا تستضيف؟ لا تحتاج فكرة كبيرة. أفضل البدايات بسيطة:
- جلسة طبخ من وصفة عائلتك
- ورشة صغيرة للحرف أو الخط العربي
- مشية غروب تحبها أصلاً
- أمسية ألعاب لوحية في مقهى
- جلسة تذوق قهوة

خمسة أمور يبحث عنها الضيوف:
١. **صور واضحة.** حقيقية ومضيئة وتُظهر النشاط. لا صور جاهزة.
٢. **عنوان بسيط.** "تذوق القهوة العربية في الدرعية" أفضل من "تجربة رائعة".
٣. **ما يشمله السعر.** طعام، أدوات، مواصلات، أو لا شيء. اذكره.
٤. **سعر عادل ومجموعة صغيرة.** القرار قرارك.
٥. **مكان لقاء آمن وسهل.** حدد المكان بدقة.

بعض الأنشطة تحتاج ترخيصاً أو تصريحاً، مثل الطعام والنقل والسياحة. تأكد مما يحتاجه نشاطك.

[شاهد قائمة الخمس دقائق]

لست جاهزاً؟ ردّ علينا وأخبرنا ماذا تتقن، ونقترح لك فكرة مناسبة.

{senderName}
Vybe

**CTA:** See the 5-minute checklist / شاهد قائمة الخمس دقائق → `/host/guide?utm_content=e2`

---

## Email 3: Finish your listing (Day 5, started but not submitted)

**Subject EN:** Your listing is waiting, {firstName}
**Subject AR:** تجربتك بانتظارك يا {firstName}
**Preview EN:** You saved "{listingTitle}". A few steps left.
**Preview AR:** حفظت "{listingTitle}". بقيت خطوات قليلة.

**Body EN**

Hi {firstName},

You started "{listingTitle}". Nice. Here is what is left:
{missingStepsList}

Common reasons people stop:
- **Photos.** Use your phone in daylight. Five photos is enough.
- **Price.** Not sure? Think about your time and costs, then pick a fair price. You can change it later.
- **Dates.** Start with 2 or 3 dates. Add more when you are ready.

Your draft is saved. It takes about 10 minutes to finish.

[Finish your listing]

Stuck? Reply, or message us on WhatsApp: {whatsappNumber}. We can help you finish it.

{senderName}
Vybe

**Body AR (needs native review)**

مرحباً {firstName}،

بدأت إنشاء "{listingTitle}". ممتاز. هذا ما تبقى:
{missingStepsList}

أسباب شائعة للتوقف:
- **الصور.** استخدم جوالك في ضوء النهار. خمس صور تكفي.
- **السعر.** غير متأكد؟ فكّر في وقتك وتكاليفك واختر سعراً عادلاً. يمكنك تغييره لاحقاً.
- **المواعيد.** ابدأ بموعدين أو ثلاثة، وأضف المزيد لاحقاً.

مسودتك محفوظة. إكمالها يأخذ حوالي ١٠ دقائق.

[أكمل إدراج تجربتك]

عالق؟ ردّ علينا أو راسلنا على واتساب: {whatsappNumber}. نساعدك في إكمالها.

{senderName}
Vybe

**CTA:** Finish your listing / أكمل إدراج تجربتك → deep link to draft, `utm_content=e3`

---

## Email 4: What happens next (Day 7, listing submitted)

**Subject EN:** We are reviewing "{listingTitle}"
**Subject AR:** نراجع الآن "{listingTitle}"
**Preview EN:** What we check, and how to prepare for your first guests.
**Preview AR:** ما الذي نراجعه، وكيف تستعد لأول ضيوفك.

**Body EN**

Hi {firstName},

Thank you for submitting "{listingTitle}". Our team will reply within {reviewHours} hours. **[CONFIRM SLA]**

What we check:
- Photos are clear and show the real experience.
- The description is honest.
- The price and group size make sense.
- The meeting place is safe and easy to find.

If we need a change, we tell you exactly what and why. Most changes take a few minutes.

While you wait, prepare:
- **Your link.** Once approved, you get a personal booking link and a QR poster.
- **Your first guests.** Tell 5 friends or followers the date. Early bookings help new listings.
- **Your welcome message.** Write 2 lines to send to guests when they book.

[Get your share kit]

{senderName}
Vybe

**Body AR (needs native review)**

مرحباً {firstName}،

شكراً لإرسال "{listingTitle}". سيرد عليك فريقنا خلال {reviewHours} ساعة.

ما الذي نراجعه:
- الصور واضحة وتُظهر التجربة الحقيقية.
- الوصف صادق.
- السعر وعدد الضيوف منطقيان.
- مكان اللقاء آمن وسهل الوصول.

إذا احتجنا تعديلاً، نخبرك بما هو بالضبط ولماذا. أغلب التعديلات تأخذ دقائق.

وأنت تنتظر، استعد:
- **رابطك.** عند الموافقة تحصل على رابط حجز خاص وملصق QR.
- **أول ضيوفك.** أخبر ٥ من أصدقائك أو متابعيك بالموعد. الحجوزات المبكرة تساعد التجارب الجديدة.
- **رسالة الترحيب.** اكتب سطرين ترسلهما للضيوف عند الحجز.

[احصل على حزمة المشاركة]

{senderName}
Vybe

**CTA:** Get your share kit / احصل على حزمة المشاركة → `/host/share-kit?utm_content=e4` **[Build item: share kit page]**

---

## Email 5: Get your first booking (Day 14, approved, no booking)

**Subject EN:** "{listingTitle}" is live. Let's get your first booking
**Subject AR:** "{listingTitle}" منشورة الآن. لنحصل على أول حجز
**Preview EN:** Three simple ways to share your link today.
**Preview AR:** ثلاث طرق بسيطة لمشاركة رابطك اليوم.

**Body EN**

Hi {firstName},

Your experience is live on Vybe. The first booking is the hardest, so here are three simple things to try this week:

1. **Share your link in your WhatsApp status and groups.** Add one line: "I am hosting {listingTitle} on {date}. {spots} spots."
2. **Post a short video.** 15 seconds of the place or the activity. Put your link in your bio.
3. **Invite a friend to the first session.** Honest early reviews help your listing.

Tips:
- Open dates on Friday and Saturday. Many guests plan weekends.
- Reply to guest questions fast. A quick answer often turns into a booking.
- Keep group size small and clear.

Your link: {hostLink}

[Share your link]

If you need help with photos, text or timing, reply to this email.

{senderName}
Vybe

**Body AR (needs native review)**

مرحباً {firstName}،

تجربتك الآن منشورة على Vybe. الحجز الأول هو الأصعب، فجرّب هذه الأمور البسيطة هذا الأسبوع:

١. **شارك رابطك في حالة واتساب والمجموعات.** أضف سطراً واحداً: "أستضيف {listingTitle} يوم {date}. المقاعد المتاحة {spots}."
٢. **انشر فيديو قصيراً.** ١٥ ثانية للمكان أو للنشاط. ضع رابطك في السيرة الذاتية للحساب.
٣. **ادعُ صديقاً للجلسة الأولى.** التقييمات الصادقة المبكرة تساعد تجربتك.

نصائح:
- افتح مواعيد الجمعة والسبت. كثيرون يخططون لنهاية الأسبوع.
- ردّ بسرعة على أسئلة الضيوف. الرد السريع غالباً يتحول إلى حجز.
- اجعل عدد الضيوف صغيراً وواضحاً.

رابطك: {hostLink}

[شارك رابطك]

إن احتجت مساعدة في الصور أو النص أو التوقيت، ردّ على هذا البريد.

{senderName}
Vybe

**CTA:** Share your link / شارك رابطك → native share sheet with WhatsApp first, `utm_content=e5`

---

## Technical notes

- Merge fields needed: `firstName`, `city`, `fee`, `reviewHours`, `payoutDays`, `listingTitle`, `missingStepsList`, `hostLink`, `date`, `spots`, `whatsappNumber`, `senderName`, `companyLegal`.
- Events to log: `email_sent`, `email_opened` (if tracked with consent), `host_listing_started`, `host_listing_submitted`, `host_listing_approved`, `host_first_booking_received`.
- Success metrics: see `launch-plan.md` KPIs (host listing completion, host activation). `[TARGET: set after first 50 sends]`
- Deliverability: SPF, DKIM, DMARC on the sending domain **[CONFIRM mail provider not yet wired in app; see audit P0-4]**.
- Use a plain-text version of each email.
- Legal: unsubscribe link, correct sender identity, consent record. **[CONFIRM with legal under PDPL]**

## Next actions

| Who | What | When |
|---|---|---|
| Owner | Confirm fee, review SLA, payout timing so the placeholders can be filled | Before first send |
| Native Arabic editor | Review all Arabic bodies and subjects | Before build |
| Engineering | Wire the mail transport and these 5 templates (RTL tested), plus the share-kit page and draft deep links | Before Week 2 of launch |
| Marketing lead | Pick the sender name and a monitored reply inbox | Before first send |
| Marketing lead | Add a WhatsApp version of emails 3 and 5 for hosts reached by outreach | Week 2 |
| Analyst | Set up the sequence funnel in the dashboard | Week 2 |
