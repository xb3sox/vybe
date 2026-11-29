import { describe, expect, it, vi } from "vitest";

import {
  createMoyasarProvider,
  createPaymentProvider,
  fakePaymentControls,
  isPaymentError,
} from "../index";

const simulatorUrl = (ref: string) =>
  `http://localhost:3202/checkout/pay?ref=${ref}`;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

describe("createPaymentProvider", () => {
  it("uses the fake provider without keys outside production", () => {
    const provider = createPaymentProvider({
      nodeEnv: "development",
      appUrl: "http://localhost:3202",
      simulatorUrl,
    });
    expect(provider.isFake).toBe(true);
  });

  it("refuses the fake provider in production (fails closed)", () => {
    const run = () =>
      createPaymentProvider({
        nodeEnv: "production",
        appUrl: "https://vybe.sa",
        simulatorUrl,
      });
    expect(run).toThrow(/MOYASAR_SECRET_KEY is required/);
  });

  it("refuses the fake in production on a public host even when allowed", () => {
    expect(() =>
      createPaymentProvider({
        nodeEnv: "production",
        appUrl: "https://vybe.sa",
        allowFake: true,
        simulatorUrl,
      }),
    ).toThrow(/MOYASAR_SECRET_KEY is required/);
  });

  it("allows an explicit local production walk-through", () => {
    const provider = createPaymentProvider({
      nodeEnv: "production",
      appUrl: "http://localhost:3202",
      allowFake: true,
      simulatorUrl,
    });
    expect(provider.isFake).toBe(true);
  });

  it("requires a webhook secret with a Moyasar key", () => {
    expect(() =>
      createPaymentProvider({
        nodeEnv: "development",
        appUrl: "http://localhost:3202",
        moyasarSecretKey: "sk_test_x",
        simulatorUrl,
      }),
    ).toThrow(/MOYASAR_WEBHOOK_SECRET/);
  });
});

describe("fake provider", () => {
  const provider = createPaymentProvider({
    nodeEnv: "test",
    appUrl: "http://localhost:3202",
    simulatorUrl,
  });

  const create = () =>
    provider.createPayment({
      amountHalalas: 22_400,
      currency: "SAR",
      description: "Test",
      reference: "charge_1",
      notifyUrl: "http://localhost/webhook",
      returnUrl: "http://localhost/return",
      backUrl: "http://localhost/back",
      expiresAt: new Date(Date.now() + 60_000),
      locale: "ar",
    });

  it("is pending until settled, then paid with a charge ref", async () => {
    const { providerRef, redirectUrl } = await create();
    expect(redirectUrl).toContain(providerRef);
    expect((await provider.fetchPayment(providerRef)).status).toBe("PENDING");

    fakePaymentControls.settle(providerRef, "paid");
    const paid = await provider.fetchPayment(providerRef);
    expect(paid.status).toBe("PAID");
    expect(paid.chargeRef).toBeTruthy();
  });

  it("accepts signed webhooks and rejects forged ones", async () => {
    const { providerRef } = await create();
    const signed = fakePaymentControls.webhook(providerRef);
    expect((await provider.verifyWebhook(signed))?.providerRef).toBe(
      providerRef,
    );

    expect(
      await provider.verifyWebhook({
        rawBody: signed.rawBody,
        headers: new Headers(),
      }),
    ).toBeNull();
    expect(
      await provider.verifyWebhook({
        rawBody: signed.rawBody.replace(providerRef, "fake_other"),
        headers: signed.headers,
      }),
    ).toBeNull();
  });

  it("refunds partially then fully, and replays a duplicate refund", async () => {
    const { providerRef } = await create();
    fakePaymentControls.settle(providerRef, "paid");
    const chargeRef =
      (await provider.fetchPayment(providerRef)).chargeRef ?? "";

    const first = await provider.refund({
      chargeRef,
      amountHalalas: 10_000,
      alreadyRefundedHalalas: 0,
    });
    expect(first).toEqual({ refundedTotalHalalas: 10_000, replayed: false });

    /* Same call again (our DB write was lost): provider already has it. */
    const replay = await provider.refund({
      chargeRef,
      amountHalalas: 10_000,
      alreadyRefundedHalalas: 0,
    });
    expect(replay.replayed).toBe(true);

    const rest = await provider.refund({
      chargeRef,
      amountHalalas: 12_400,
      alreadyRefundedHalalas: 10_000,
    });
    expect(rest.refundedTotalHalalas).toBe(22_400);

    await expect(
      provider.refund({
        chargeRef,
        amountHalalas: 1,
        alreadyRefundedHalalas: 22_400,
      }),
    ).rejects.toSatisfy(isPaymentError);
  });
});

const moyasarEvent = (secret: string | undefined, live = false) => ({
  rawBody: JSON.stringify({
    id: "evt_1",
    type: "payment_paid",
    secret_token: secret,
    live,
    data: { id: "pay_ok", invoice_id: "inv_1" },
  }),
  headers: new Headers(),
});

describe("Moyasar provider", () => {
  const invoice = {
    id: "inv_1",
    status: "initiated",
    amount: 22_400,
    currency: "SAR",
    url: "https://checkout.moyasar.com/invoices/inv_1?lang=en",
    payments: [],
    metadata: { reference: "charge_1" },
  };

  it("creates a hosted invoice in halalas with basic auth and never sends card data", async () => {
    const fetchMock = vi.fn<typeof fetch>(() => Promise.resolve(json(invoice)));
    const provider = createMoyasarProvider({
      secretKey: "sk_test_abc",
      webhookSecret: "whsec",
      fetch: fetchMock,
    });

    const created = await provider.createPayment({
      amountHalalas: 22_400,
      currency: "SAR",
      description: "Desert dinner × 2",
      reference: "charge_1",
      notifyUrl: "https://vybe.sa/api/payments/webhooks/moyasar",
      returnUrl: "https://vybe.sa/checkout/return",
      backUrl: "https://vybe.sa/checkout",
      expiresAt: new Date("2026-12-01T10:15:00Z"),
      locale: "ar",
    });

    expect(created.providerRef).toBe("inv_1");
    expect(new URL(created.redirectUrl).searchParams.get("lang")).toBe("ar");

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("https://api.moyasar.com/v1/invoices");
    const headers = init?.headers as Record<string, string>;
    expect(headers.authorization).toBe(
      `Basic ${Buffer.from("sk_test_abc:").toString("base64")}`,
    );
    const body = JSON.parse(
      typeof init?.body === "string" ? init.body : "{}",
    ) as Record<string, unknown>;
    expect(body).toMatchObject({
      amount: 22_400,
      currency: "SAR",
      callback_url: "https://vybe.sa/api/payments/webhooks/moyasar",
      success_url: "https://vybe.sa/checkout/return",
      expired_at: "2026-12-01T10:15:00.000Z",
    });
    expect(Object.keys(body)).not.toContain("source");
  });

  it("maps a paid invoice and its mada charge", async () => {
    const provider = createMoyasarProvider({
      secretKey: "sk_test_abc",
      webhookSecret: "whsec",
      fetch: () =>
        Promise.resolve(
          json({
            ...invoice,
            status: "paid",
            payments: [
              {
                id: "pay_failed",
                status: "failed",
                amount: 22_400,
                currency: "SAR",
                refunded: 0,
                source: { type: "creditcard", company: "visa" },
              },
              {
                id: "pay_ok",
                status: "paid",
                amount: 22_400,
                currency: "SAR",
                refunded: 0,
                source: { type: "creditcard", company: "mada" },
              },
            ],
          }),
        ),
    });

    const fetched = await provider.fetchPayment("inv_1");
    expect(fetched).toMatchObject({
      status: "PAID",
      amountHalalas: 22_400,
      chargeRef: "pay_ok",
      method: "mada",
    });
  });

  it("verifies the webhook secret token and the live/test mode", async () => {
    const provider = createMoyasarProvider({
      secretKey: "sk_test_abc",
      webhookSecret: "whsec_correct",
    });

    expect(
      (await provider.verifyWebhook(moyasarEvent("whsec_correct")))
        ?.providerRef,
    ).toBe("inv_1");
    expect(
      await provider.verifyWebhook(moyasarEvent("whsec_wrong")),
    ).toBeNull();
    expect(await provider.verifyWebhook(moyasarEvent(undefined))).toBeNull();
    expect(
      await provider.verifyWebhook(moyasarEvent("whsec_correct", true)),
    ).toBeNull();
    expect(
      await provider.verifyWebhook({
        rawBody: "not json",
        headers: new Headers(),
      }),
    ).toBeNull();
  });

  it("does not re-send a refund Moyasar already applied", async () => {
    const fetchMock = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        json({
          id: "pay_ok",
          status: "refunded",
          amount: 22_400,
          currency: "SAR",
          refunded: 22_400,
        }),
      ),
    );
    const provider = createMoyasarProvider({
      secretKey: "sk_test_abc",
      webhookSecret: "whsec",
      fetch: fetchMock,
    });

    const result = await provider.refund({
      chargeRef: "pay_ok",
      amountHalalas: 22_400,
      alreadyRefundedHalalas: 0,
    });
    expect(result.replayed).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not leak provider error bodies", async () => {
    const provider = createMoyasarProvider({
      secretKey: "sk_test_abc",
      webhookSecret: "whsec",
      fetch: () => Promise.resolve(json({ message: "secret detail" }, 401)),
    });
    await expect(provider.fetchPayment("inv_1")).rejects.toThrow(
      /failed with 401/,
    );
  });
});
