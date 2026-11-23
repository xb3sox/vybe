// Task 3 — independent money-path verification against the live dev server (:3000)
// `export {}` makes this a TS module so top-level await type-checks under the
// full-project tsc gate (bun executes it as a module either way).
export {};
const BASE = "http://localhost:3000";
const jars: Record<string, string> = {};

async function login(email: string, password: string, key: string) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const setCookie = res.headers.getSetCookie?.() ?? [];
  const c = setCookie.map((s) => s.split(";")[0]).join("; ");
  jars[key] = c;
  const j = await res.json();
  if (!j.ok) throw new Error(`login ${email}: ${JSON.stringify(j)}`);
  console.log(`login ${key}: ${j.data.name} (${j.data.role})`);
}

async function api(key: string, path: string, init?: RequestInit) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", cookie: jars[key], ...(init?.headers ?? {}) },
  });
  const j = await res.json().catch(() => ({ ok: false, error: "non-json" }));
  return { status: res.status, j };
}

let failures = 0;
function check(name: string, cond: boolean, detail: string) {
  console.log(`${cond ? "PASS" : "FAIL"} ${name} ${cond ? "" : "-> " + detail}`);
  if (!cond) failures++;
}

await login("demo@vybe.io", "Demo123!", "guest");
await login("maya@vybe.io", "Host123!", "host");
await login("admin@vybe.io", "Admin123!", "admin");

// ---------- 1. pick the $95 catamaran listing, find a far-future OPEN slot ----------
const list = await api("guest", "/api/experiences?limit=20");
const items = list.j.data.items ?? list.j.data;
const exp = items.find((e: { title: string }) => e.title.includes("Catamaran"));
check("listing wire price is 95 dollars", exp?.price === 95, `got ${exp?.price}`);

const detail = await api("guest", `/api/experiences/${exp.id}/availability`);
const slots = detail.j.data?.availability ?? detail.j.data?.slots ?? (Array.isArray(detail.j.data) ? detail.j.data : []);
const slot = slots.find((s: { status: string; startAt: string }) => s.status === "OPEN" && new Date(s.startAt).getTime() > Date.now() + 72 * 36e5);
check("found a >72h-out OPEN slot", !!slot, JSON.stringify(slots.slice(0, 2)));

// ---------- 2. book 3 guests: subtotal 285, fee Math.round(28500*0.12)=3420 ($34.20), total 319.20 ----------
if (slot) {
  const key = `vybe-verify-${Date.now()}`;
  const book = await api("guest", "/api/bookings", {
    method: "POST",
    body: JSON.stringify({
      experienceId: exp.id,
      slotId: slot.id,
      guests: 3,
      idempotencyKey: key,
      card: { number: "4242424242424242", name: "Alex Rivera", expiry: "12/29", cvc: "123" },
    }),
  });
  check("booking created", book.status === 200 || book.status === 201, JSON.stringify(book.j).slice(0, 300));
  const b = book.j.data;
  console.log("booking money (wire):", { subtotal: b.subtotal, serviceFee: b.serviceFee, totalAmount: b.totalAmount, code: b.code });
  check("subtotal == 285", b.subtotal === 285, `${b.subtotal}`);
  check("fee == 34.2 (round(28500*.12)=3420c)", b.serviceFee === 34.2, `${b.serviceFee}`);
  check("total == 319.2", b.totalAmount === 319.2, `${b.totalAmount}`);
  check("payment nested PAID", b.payment?.status === "PAID", `${b.payment?.status}`);

  // idempotent replay must return the SAME booking, no double charge
  const replay = await api("guest", "/api/bookings", {
    method: "POST",
    body: JSON.stringify({
      experienceId: exp.id,
      slotId: slot.id,
      guests: 3,
      idempotencyKey: key,
      card: { number: "4242424242424242", name: "Alex Rivera", expiry: "12/29", cvc: "123" },
    }),
  });
  check("idempotent replay same booking id", replay.j.data?.id === b.id, JSON.stringify(replay.j.data?.id));

  // cancel >24h out -> full refund 319.2, payment REFUNDED
  const cancel = await api("guest", `/api/bookings/${b.id}`, { method: "PATCH", body: JSON.stringify({ action: "cancel" }) });
  check("cancel ok", cancel.status === 200, JSON.stringify(cancel.j).slice(0, 200));
  check("refund == total (319.2)", cancel.j.data?.refundAmount === 319.2, `${cancel.j.data?.refundAmount}`);
  check("payment REFUNDED", cancel.j.data?.payment?.status === "REFUNDED", `${cancel.j.data?.payment?.status}`);
}

// ---------- 3. host overview (maya) ----------
const ov = await api("host", "/api/host/overview");
const s = ov.j.data?.stats ?? {};
console.log("host stats (wire):", { totalEarnings: s.totalEarnings, availableBalance: s.availableBalance, pendingPayout: s.pendingPayout, paidPayout: s.paidPayout });
check("host stats are finite numbers", [s.totalEarnings, s.availableBalance, s.pendingPayout, s.paidPayout].every((v) => typeof v === "number" && Number.isFinite(v)), JSON.stringify(s));
check("balance math: earnings-paid-pending == available", Math.abs(s.totalEarnings - s.paidPayout - s.pendingPayout - s.availableBalance) < 1e-9, JSON.stringify(s));
const dp2 = (v: number) => Math.abs(v - Math.round(v * 100) / 100) < 1e-9; // float-safe 2dp check
check("availableBalance 2dp-exact", dp2(s.availableBalance), `${s.availableBalance}`);

// ---------- 4. admin overview ----------
const ad = await api("admin", "/api/admin/overview");
const st = ad.j.data?.stats ?? {};
console.log("admin stats (wire):", { gmv: st.gmv, revenue: st.revenue, refunds: st.refunds });
check("gmv/revenue/refunds finite", [st.gmv, st.revenue, st.refunds].every((v) => typeof v === "number" && Number.isFinite(v)), JSON.stringify(st));
check("gmv 2dp-exact", dp2(st.gmv), `${st.gmv}`);

// ---------- 5. sub-cent payout rejection ----------
const bad = await api("host", "/api/host/payouts", { method: "POST", body: JSON.stringify({ amount: 10.005 }) });
check("payout 10.005 rejected (4xx)", bad.status >= 400 && bad.status < 500, `${bad.status} ${JSON.stringify(bad.j).slice(0, 120)}`);

console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
