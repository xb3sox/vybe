import { describe, expect, it, vi } from "vitest";

import {
  createMoyasarProvider,
  createPaymentProvider,
  fakePaymentControls,
  isPaymentError,
  PaymentErrorCode,
} from "../index";

const simulatorUrl = (ref: string) =>
  `http://localhost:3202/checkout/pay?ref=${ref}`;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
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

describe("createPaymentProvider", () => {
  it("uses the fake provider without keys outside production", () => {
    for (const nodeEnv of ["development", "test"]) {
      expect(createPaymentProvider({ nodeEnv, simulatorUrl }).isFake).toBe(
        true,
      );
    }
  });

  it("never uses the fake provider in production (fails closed)", () => {
    expect(() =>
      createPaymentProvider({ nodeEnv: "production", simulatorUrl }),
    ).toThrow(/MOYASAR_SECRET_KEY is required/);
  });

  it("uses Moyasar in production when keys are set", () => {
    const provider = createPaymentProvider({
      nodeEnv: "production",
      moyasarSecretKey: "sk_live_x",
      moyasarWebhookSecret: "whsec",
      simulatorUrl,
    });
    expect(provider).toMatchObject({ name: "moyasar", isFake: false });
    expect(provider.minimumAmountHalalas).toBe(100);
  });

  it("requires a webhook secret with a Moyasar key", () => {
    expect(() =>
      createPaymentProvider({
        nodeEnv: "development",
        moyasarSecretKey: "sk_test_x",
        simulatorUrl,
      }),
    ).toThrow(/MOYASAR_WEBHOOK_SECRET/);
  });
});

describe("fake provider", () => {
  const provider = createPaymentProvider({ nodeEnv: "test", simulatorUrl });

  const create = () =>
    provider.createPayment({
      amountHalalas: 22_400,
      currency: "SAR",
      description: "Test",
      reference: "charge_1",
      notifyUrl: "http://localhost/callback",
      returnUrl: "http://localhost/return",
      backUrl: "http://localhost/back",
      expiresAt: new Date(Date.now() + 60_000),
      locale: "ar",
    });

  it("is pending until settled, then paid with a captured charge", async () => {
    const { providerRef, redirectUrl } = await create();
    expect(redirectUrl).toContain(providerRef);
    expect((await provider.fetchPayment(providerRef)).status).toBe("PENDING");

    fakePaymentControls.settle(providerRef, "paid");
    const paid = await provider.fetchPayment(providerRef);
    expect(paid).toMatchObject({
      status: "PAID",
      capturedHalalas: 22_400,
      chargeCurrency: "SAR",
    });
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

  it("refunds partially then fully and never past the charge", async () => {
    const { providerRef } = await create();
    fakePaymentControls.settle(providerRef, "paid");
    const chargeRef =
      (await provider.fetchPayment(providerRef)).chargeRef ?? "";

    expect(await provider.refund({ chargeRef, amountHalalas: 10_000 })).toEqual(
      { refundedTotalHalalas: 10_000 },
    );
    expect(
      (await provider.refund({ chargeRef, amountHalalas: 12_400 }))
        .refundedTotalHalalas,
    ).toBe(22_400);
    expect((await provider.fetchCharge(chargeRef)).refundedHalalas).toBe(
      22_400,
    );
    await expect(
      provider.refund({ chargeRef, amountHalalas: 1 }),
    ).rejects.toSatisfy(isPaymentError);
  });

  it("a timed-out refund still moved money (reconcile with fetchCharge)", async () => {
    const { providerRef } = await create();
    fakePaymentControls.settle(providerRef, "paid");
    const chargeRef =
      (await provider.fetchPayment(providerRef)).chargeRef ?? "";
    fakePaymentControls.timeoutRefunds(providerRef, 1);

    await expect(
      provider.refund({ chargeRef, amountHalalas: 5_000 }),
    ).rejects.toSatisfy(isPaymentError);
    expect((await provider.fetchCharge(chargeRef)).refundedHalalas).toBe(5_000);
  });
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
      notifyUrl: "https://vybe.sa/api/payments/callbacks/moyasar",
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
      /* The invoice callback goes to the dedicated callback route, not the webhook. */
      callback_url: "https://vybe.sa/api/payments/callbacks/moyasar",
      success_url: "https://vybe.sa/checkout/return",
      expired_at: "2026-12-01T10:15:00.000Z",
    });
    expect(Object.keys(body)).not.toContain("source");
  });

  it("maps a paid invoice and its mada charge, with the captured amount", async () => {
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
                captured: 22_400,
                currency: "SAR",
                refunded: 0,
                source: { type: "creditcard", company: "mada" },
              },
            ],
          }),
        ),
    });

    expect(await provider.fetchPayment("inv_1")).toMatchObject({
      status: "PAID",
      amountHalalas: 22_400,
      capturedHalalas: 22_400,
      chargeCurrency: "SAR",
      refundedHalalas: 0,
      chargeRef: "pay_ok",
      method: "mada",
    });
  });

  it("reports the refunded total of an invoice refunded at the provider", async () => {
    const provider = createMoyasarProvider({
      secretKey: "sk_test_abc",
      webhookSecret: "whsec",
      fetch: () =>
        Promise.resolve(
          json({
            ...invoice,
            status: "refunded",
            payments: [
              {
                id: "pay_ok",
                status: "refunded",
                amount: 22_400,
                captured: 22_400,
                currency: "SAR",
                refunded: 22_400,
              },
            ],
          }),
        ),
    });
    expect(await provider.fetchPayment("inv_1")).toMatchObject({
      status: "PAID",
      capturedHalalas: 22_400,
      refundedHalalas: 22_400,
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

  it("refund is one POST; fetchCharge reads the refunded total", async () => {
    const fetchMock = vi.fn<typeof fetch>((input) =>
      Promise.resolve(
        json({
          id: "pay_ok",
          status: "refunded",
          amount: 22_400,
          captured: 22_400,
          currency: "SAR",
          refunded: (typeof input === "string" ? input : "").endsWith("/refund")
            ? 10_000
            : 0,
        }),
      ),
    );
    const provider = createMoyasarProvider({
      secretKey: "sk_test_abc",
      webhookSecret: "whsec",
      fetch: fetchMock,
    });

    expect(await provider.fetchCharge("pay_ok")).toEqual({
      chargeRef: "pay_ok",
      amountHalalas: 22_400,
      currency: "SAR",
      refundedHalalas: 0,
    });
    expect(
      await provider.refund({ chargeRef: "pay_ok", amountHalalas: 10_000 }),
    ).toEqual({ refundedTotalHalalas: 10_000 });
    const [url, init] = fetchMock.mock.calls[1] ?? [];
    expect(url).toBe("https://api.moyasar.com/v1/payments/pay_ok/refund");
    expect(init?.method).toBe("POST");
    expect(fetchMock).toHaveBeenCalledTimes(2);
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

  it("tells a refused refund (4xx) apart from an ambiguous one (5xx, timeout)", async () => {
    const answer = (status: number | null) =>
      createMoyasarProvider({
        secretKey: "sk_test_abc",
        webhookSecret: "whsec",
        fetch: () =>
          status === null
            ? Promise.reject(new Error("timeout"))
            : Promise.resolve(json({ message: "no" }, status)),
      }).refund({ chargeRef: "pay_1", amountHalalas: 100 });

    await expect(answer(400)).rejects.toMatchObject({
      paymentCode: PaymentErrorCode.REJECTED,
    });
    for (const status of [500, 502, 408, 409, null]) {
      await expect(answer(status)).rejects.toMatchObject({
        paymentCode: PaymentErrorCode.PROVIDER,
      });
    }
  });
});
