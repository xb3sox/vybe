"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { formatMoney, useTranslation } from "@workspace/i18n";
import { cn } from "@workspace/ui";
import { Button } from "@workspace/ui-web/button";
import { Spinner } from "@workspace/ui-web/spinner";

import { pathsConfig } from "~/config/paths";

import { bookingsMutations } from "../lib/api";

const METHODS = ["mada", "applepay", "stcpay", "card"] as const;
type Method = (typeof METHODS)[number];

/**
 * Stand-in for the provider's hosted page while no Moyasar keys are set.
 * It only tells the fake provider what happened; the booking is then
 * confirmed by the same signed-webhook → fetch-to-confirm path as Moyasar.
 */
export const PaySimulator = ({
  providerRef,
  bookingId,
  isAmend,
  amountHalalas,
  currency,
  locale,
}: {
  providerRef: string;
  bookingId: string;
  isAmend: boolean;
  amountHalalas: number;
  currency: string;
  locale: string;
}) => {
  const { t } = useTranslation("bookings");
  const router = useRouter();
  const [method, setMethod] = useState<Method>("mada");
  const settle = useMutation({
    ...bookingsMutations.fakeSettle,
    onSuccess: () =>
      router.push(pathsConfig.checkout.return(bookingId, isAmend)),
  });
  const amount = formatMoney(amountHalalas, { locale, currency });

  return (
    <div className="flex flex-col gap-5">
      <fieldset className="flex flex-col gap-2">
        <legend className="type-small text-muted-foreground mb-2">
          {t("pay.method")}
        </legend>
        <div className="grid grid-cols-2 gap-2">
          {METHODS.map((value) => (
            <label
              key={value}
              className={cn(
                "type-body flex min-h-12 cursor-pointer items-center justify-center rounded-lg border px-3 transition-colors duration-150",
                method === value
                  ? "border-primary bg-accent text-accent-foreground"
                  : "border-input text-foreground",
              )}
            >
              <input
                type="radio"
                name="method"
                value={value}
                className="sr-only"
                checked={method === value}
                onChange={() => setMethod(value)}
              />
              {t(`receipt.method.${value}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-col gap-2 sm:flex-row-reverse">
        <Button
          size="lg"
          className="min-h-12 flex-1"
          disabled={settle.isPending}
          onClick={() =>
            settle.mutate({ ref: providerRef, outcome: "paid", method })
          }
        >
          {settle.isPending ? (
            <Spinner className="size-4" />
          ) : (
            t("pay.approve", { amount })
          )}
        </Button>
        <Button
          size="lg"
          variant="outline"
          className="min-h-12"
          disabled={settle.isPending}
          onClick={() =>
            settle.mutate({ ref: providerRef, outcome: "failed", method })
          }
        >
          {t("pay.decline")}
        </Button>
      </div>
    </div>
  );
};
