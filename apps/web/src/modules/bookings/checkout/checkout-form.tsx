"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { formatMoney, useTranslation } from "@workspace/i18n";
import { Button } from "@workspace/ui-web/button";
import { Spinner } from "@workspace/ui-web/spinner";

import { pathsConfig } from "~/config/paths";

import { bookingsMutations } from "../lib/api";
import { GuestStepper } from "../trip/guest-stepper";

export interface CheckoutFormProps {
  readonly slotId: string;
  readonly guests: number;
  readonly minGuests: number;
  readonly maxGuests: number;
  readonly totalHalalas: number;
  readonly currency: string;
  readonly locale: string;
  readonly canPay: boolean;
}

const newKey = () => crypto.randomUUID();

/**
 * Party size (asked once: it comes from the experience page and can be edited
 * here in place) + pay. One idempotency key per party size, reused on retry,
 * so a double click or a network retry never creates a second booking.
 */
export const CheckoutForm = (props: CheckoutFormProps) => {
  const { t } = useTranslation("bookings");
  const router = useRouter();
  const [isRequoting, startRequote] = useTransition();
  const [keys, setKeys] = useState<Record<number, string>>({});
  const [isRedirecting, setIsRedirecting] = useState(false);

  const keyFor = (guests: number) => {
    const existing = keys[guests];
    if (existing) return existing;
    const created = newKey();
    setKeys((current) => ({ ...current, [guests]: created }));
    return created;
  };

  const checkout = useMutation({
    ...bookingsMutations.checkout,
    onSuccess: (result) => {
      setIsRedirecting(true);
      window.location.assign(result.redirectUrl);
    },
  });

  const isBusy = checkout.isPending || isRedirecting || isRequoting;
  const amount = formatMoney(props.totalHalalas, {
    locale: props.locale,
    currency: props.currency,
  });

  return (
    <div className="flex flex-col gap-5">
      <GuestStepper
        id="checkout-guests"
        value={props.guests}
        min={props.minGuests}
        max={props.maxGuests}
        locale={props.locale}
        label={t("checkout.guests")}
        decreaseLabel={t("checkout.decrease")}
        increaseLabel={t("checkout.increase")}
        disabled={isBusy}
        onChange={(guests) =>
          startRequote(() =>
            router.replace(pathsConfig.checkout.index(props.slotId, guests), {
              scroll: false,
            }),
          )
        }
      />

      <Button
        size="lg"
        className="min-h-12 w-full"
        disabled={!props.canPay || isBusy}
        onClick={() =>
          checkout.mutate({
            slotId: props.slotId,
            guests: props.guests,
            idempotencyKey: keyFor(props.guests),
          })
        }
      >
        {isBusy ? (
          <>
            <Spinner className="size-4" />
            <span>{isRequoting ? amount : t("checkout.paying")}</span>
          </>
        ) : (
          t("checkout.pay", { amount })
        )}
      </Button>
    </div>
  );
};
