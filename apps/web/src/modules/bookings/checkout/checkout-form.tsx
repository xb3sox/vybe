"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { formatMoney, useTranslation } from "@workspace/i18n";
import { Button } from "@workspace/ui-web/button";
import { Checkbox } from "@workspace/ui-web/checkbox";
import { Field, FieldLabel } from "@workspace/ui-web/field";
import { Spinner } from "@workspace/ui-web/spinner";

import { pathsConfig } from "~/config/paths";

import { bookingsMutations } from "../lib/api";
import { GuestStepper } from "../trip/guest-stepper";

import type { RestrictedAudience } from "@workspace/api/lib/experiences";

export interface CheckoutFormProps {
  readonly slotId: string;
  readonly guests: number;
  readonly minGuests: number;
  readonly maxGuests: number;
  readonly totalHalalas: number;
  readonly currency: string;
  readonly locale: string;
  readonly canPay: boolean;
  /** Who the session is for (women only, families…): the guest must confirm it before paying. */
  readonly audienceNotice?: string;
  /** The restrictions that notice covers; sent with the checkout so the API can check them. */
  readonly restrictedAudience?: readonly RestrictedAudience[];
}

const newKey = () => crypto.randomUUID();

/**
 * Party size (asked once: it comes from the experience page and can be edited
 * here in place) + pay. One idempotency key per party size and total, reused
 * on retry, so a double click or a network retry never creates a second
 * booking. The shown total is sent along: if the price changed meanwhile the
 * server refuses (nothing is charged), the page re-quotes and the guest
 * confirms the new total with another tap.
 */
export const CheckoutForm = (props: CheckoutFormProps) => {
  const { t } = useTranslation("bookings");
  const router = useRouter();
  const [isRequoting, startRequote] = useTransition();
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [isRedirecting, setIsRedirecting] = useState(false);
  const [hasAcknowledged, setHasAcknowledged] = useState(false);
  /** The total the guest tried to pay when the request failed (to spot a price change). */
  const [failedAt, setFailedAt] = useState<{
    guests: number;
    totalHalalas: number;
  } | null>(null);

  const keyFor = (guests: number, totalHalalas: number) => {
    const id = `${guests}:${totalHalalas}`;
    const existing = keys[id];
    if (existing) return existing;
    const created = newKey();
    setKeys((current) => ({ ...current, [id]: created }));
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
  const money = (halalas: number) =>
    formatMoney(halalas, { locale: props.locale, currency: props.currency });
  const amount = money(props.totalHalalas);
  const priceChangedFrom =
    failedAt?.guests === props.guests &&
    failedAt.totalHalalas !== props.totalHalalas
      ? failedAt.totalHalalas
      : null;

  const pay = () => {
    const sent = { guests: props.guests, totalHalalas: props.totalHalalas };
    checkout.mutate(
      {
        slotId: props.slotId,
        guests: sent.guests,
        idempotencyKey: keyFor(sent.guests, sent.totalHalalas),
        expectedTotalHalalas: sent.totalHalalas,
        currency: props.currency,
        acknowledgedAudience:
          hasAcknowledged && props.restrictedAudience
            ? [...props.restrictedAudience]
            : [],
      },
      {
        /* Re-quote: a changed price shows up below, and Pay now shows the new total. */
        onError: () => {
          setFailedAt(sent);
          startRequote(() => router.refresh());
        },
      },
    );
  };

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
        onChange={(guests) => {
          setFailedAt(null);
          startRequote(() =>
            router.replace(pathsConfig.checkout(props.slotId, guests), {
              scroll: false,
            }),
          );
        }}
      />

      {priceChangedFrom !== null && (
        <p
          role="status"
          className="bg-warning/10 type-small text-foreground rounded-lg p-3"
        >
          {t("checkout.priceChanged", {
            from: money(priceChangedFrom),
            to: amount,
          })}
        </p>
      )}

      {props.audienceNotice && (
        <Field
          orientation="horizontal"
          className="bg-accent/50 items-start gap-3 rounded-lg p-3"
        >
          <Checkbox
            id="checkout-audience"
            checked={hasAcknowledged}
            onCheckedChange={setHasAcknowledged}
            disabled={isBusy}
            aria-required
            className="mt-0.5"
          />
          <FieldLabel
            htmlFor="checkout-audience"
            className="type-small text-foreground font-normal"
          >
            {props.audienceNotice}
          </FieldLabel>
        </Field>
      )}

      <Button
        size="lg"
        className="min-h-12 w-full"
        disabled={
          !props.canPay ||
          isBusy ||
          (Boolean(props.audienceNotice) && !hasAcknowledged)
        }
        onClick={pay}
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
