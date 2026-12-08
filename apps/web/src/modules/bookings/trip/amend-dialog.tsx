"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { formatMoney, useTranslation } from "@workspace/i18n";
import {
  amendChargeFor,
  amendQuoteFor,
  amendRefundFor,
} from "@workspace/payments/pricing";
import { Button } from "@workspace/ui-web/button";
import {
  Modal,
  ModalBody,
  ModalClose,
  ModalContent,
  ModalDescription,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTrigger,
} from "@workspace/ui-web/modal";
import { Spinner } from "@workspace/ui-web/spinner";
import { toast } from "@workspace/ui-web/toast";

import { bookingsMutations } from "../lib/api";
import { GuestStepper } from "./guest-stepper";

import type { CancellationPolicy } from "@workspace/shared/constants";

export interface AmendDialogProps {
  readonly bookingId: string;
  readonly version: number;
  readonly guests: number;
  readonly minGuests: number;
  /** Listing max, already capped by the seats still free on the slot. */
  readonly maxGuests: number;
  readonly unitPriceHalalas: number;
  readonly totalHalalas: number;
  readonly serviceFeeHalalas: number;
  /** Paid and still held above the current total (kept on an earlier drop). */
  readonly creditHalalas: number;
  readonly startsAt: string;
  /** The booking's snapshotted policy. */
  readonly policy: CancellationPolicy;
  readonly currency: string;
  readonly locale: string;
}

/** Party-size change. The preview uses the shared pricing module; the server re-prices. */
export const AmendDialog = (props: AmendDialogProps) => {
  const { t } = useTranslation("bookings");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [guests, setGuests] = useState(props.guests);

  const { quote, deltaHalalas } = amendQuoteFor(
    {
      unitPriceHalalas: props.unitPriceHalalas,
      totalHalalas: props.totalHalalas,
      currency: props.currency,
    },
    guests,
  );
  /* Money kept on an earlier drop pays for seats first; the server re-checks. */
  const payHalalas = amendChargeFor(deltaHalalas, props.creditHalalas);
  /* Dropped seats are refunded by the booking's own policy (#122). */
  const refund = amendRefundFor({
    current: props,
    next: quote,
    startsAt: new Date(props.startsAt),
    policy: props.policy,
  });
  const money = (halalas: number) =>
    formatMoney(halalas, { locale: props.locale, currency: props.currency });

  const amend = useMutation({
    ...bookingsMutations.amend,
    onSuccess: (result) => {
      if (result.redirectUrl) {
        window.location.assign(result.redirectUrl);
        return;
      }
      toast.add({
        type: "success",
        title:
          result.refundedHalalas > 0
            ? t("amend.successRefund", {
                amount: money(result.refundedHalalas),
              })
            : t("amend.success", { count: guests }),
      });
      setOpen(false);
      router.refresh();
    },
  });

  const isSame = guests === props.guests;

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) setGuests(props.guests);
  };

  return (
    <Modal
      open={open}
      dialog={{ onOpenChange: handleOpenChange }}
      drawer={{ onOpenChange: handleOpenChange }}
    >
      <ModalTrigger render={<Button variant="outline" className="min-h-11" />}>
        {t("amend.open")}
      </ModalTrigger>
      <ModalContent>
        <ModalHeader>
          <ModalTitle>{t("amend.title")}</ModalTitle>
          <ModalDescription>{t("amend.description")}</ModalDescription>
        </ModalHeader>
        <ModalBody className="flex flex-col gap-5">
          <GuestStepper
            id="amend-guests"
            value={guests}
            min={props.minGuests}
            max={props.maxGuests}
            locale={props.locale}
            label={t("amend.guests")}
            decreaseLabel={t("amend.decrease")}
            increaseLabel={t("amend.increase")}
            disabled={amend.isPending}
            onChange={setGuests}
          />
          <p className="type-caption text-muted-foreground">
            {t("amend.range", { min: props.minGuests, max: props.maxGuests })}
          </p>
          <div className="bg-secondary flex flex-col gap-1 rounded-lg p-4">
            <p className="type-small text-muted-foreground flex justify-between gap-4">
              <span>{t("amend.newTotal")}</span>
              <span className="type-numeric text-foreground font-semibold">
                {money(quote.totalHalalas)}
              </span>
            </p>
            <p aria-live="polite" className="type-small text-foreground">
              {isSame
                ? t("amend.same")
                : payHalalas > 0
                  ? t("amend.pay", { amount: money(payHalalas) })
                  : deltaHalalas > 0
                    ? t("amend.covered")
                    : refund > 0
                      ? t("amend.refund", { amount: money(refund) })
                      : t("amend.refundNone")}
            </p>
          </div>
        </ModalBody>
        <ModalFooter>
          <ModalClose render={<Button variant="ghost" className="min-h-11" />}>
            {t("amend.close")}
          </ModalClose>
          <Button
            className="min-h-11"
            disabled={isSame || amend.isPending}
            onClick={() =>
              amend.mutate({
                id: props.bookingId,
                guests,
                version: props.version,
              })
            }
          >
            {amend.isPending ? (
              <Spinner className="size-4" />
            ) : payHalalas > 0 ? (
              t("amend.submitPay", { amount: money(payHalalas) })
            ) : (
              t("amend.submit")
            )}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
};
