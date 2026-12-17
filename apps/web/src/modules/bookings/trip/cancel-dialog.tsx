"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { formatDateTime, formatMoney, useTranslation } from "@workspace/i18n";
import {
  guestRefundFor,
  refundDeadlinesFor,
  refundTierFor,
} from "@workspace/payments/pricing";
import { CancellationPolicy } from "@workspace/shared/constants";
import { Button } from "@workspace/ui-web/button";
import { Label } from "@workspace/ui-web/label";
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
import { Textarea } from "@workspace/ui-web/textarea";
import { toast } from "@workspace/ui-web/toast";

import { trackEvent } from "~/lib/analytics/events";

import { bookingsMutations } from "../lib/api";

export interface CancelDialogProps {
  readonly bookingId: string;
  readonly startsAt: string;
  /** The booking's snapshotted policy. */
  readonly policy: CancellationPolicy;
  readonly timezone: string;
  readonly totalHalalas: number;
  readonly serviceFeeHalalas: number;
  /** What is still held (captured − refunded): a refund can never exceed it. */
  readonly heldHalalas: number;
  readonly currency: string;
  readonly locale: string;
}

/** Cancel with a clear refund preview (tier at this moment); the server decides the real amount. */
export const CancelDialog = (props: CancelDialogProps) => {
  const { t } = useTranslation("bookings");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [now, setNow] = useState(() => new Date());

  const startsAt = new Date(props.startsAt);
  const isFlexible = props.policy === CancellationPolicy.FLEXIBLE;
  const hasStarted = startsAt.getTime() <= now.getTime();
  const tier = refundTierFor(startsAt, now, props.policy);
  const refund = Math.min(
    props.heldHalalas,
    guestRefundFor({
      totalHalalas: props.totalHalalas,
      serviceFeeHalalas: props.serviceFeeHalalas,
      startsAt,
      now,
      policy: props.policy,
    }),
  );
  const money = (halalas: number) =>
    formatMoney(halalas, { locale: props.locale, currency: props.currency });
  const { fullUntil, halfUntil } = refundDeadlinesFor(startsAt, props.policy);
  const format = (date: Date) =>
    formatDateTime(date, { locale: props.locale, timeZone: props.timezone });

  const cancel = useMutation({
    ...bookingsMutations.cancel,
    onSuccess: (result) => {
      trackEvent("booking_cancelled", {
        hasRefund: result.refundedHalalas + result.pendingRefundHalalas > 0,
      });
      toast.add({
        type: "success",
        title:
          result.pendingRefundHalalas > 0
            ? t("cancel.successPending", {
                amount: money(
                  result.refundedHalalas + result.pendingRefundHalalas,
                ),
              })
            : result.refundedHalalas > 0
              ? t("cancel.success", { amount: money(result.refundedHalalas) })
              : t("cancel.successNoRefund"),
      });
      setOpen(false);
      router.refresh();
    },
  });

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) setNow(new Date());
  };

  return (
    <Modal
      open={open}
      dialog={{ onOpenChange: handleOpenChange }}
      drawer={{ onOpenChange: handleOpenChange }}
    >
      <ModalTrigger
        render={
          <Button variant="ghost" className="text-destructive min-h-11" />
        }
      >
        {t("cancel.open")}
      </ModalTrigger>
      <ModalContent>
        <ModalHeader>
          <ModalTitle>{t("cancel.title")}</ModalTitle>
          <ModalDescription>
            {tier === "FULL" && t("cancel.full", { amount: money(refund) })}
            {tier === "HALF" &&
              t(isFlexible ? "cancel.half" : "cancel.halfPolicy", {
                amount: money(refund),
              })}
            {tier === "NONE" &&
              (hasStarted ? t("cancel.none") : t("cancel.noRefund"))}
          </ModalDescription>
        </ModalHeader>
        <ModalBody className="flex flex-col gap-4">
          {tier === "FULL" && fullUntil && (
            <p className="type-small text-muted-foreground">
              {t("cancel.deadline", { date: format(fullUntil) })}
            </p>
          )}
          {tier === "HALF" && !isFlexible && (
            <p className="type-small text-muted-foreground">
              {t("cancel.halfDeadline", { date: format(halfUntil) })}
            </p>
          )}
          {!hasStarted && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="cancel-reason">{t("cancel.reason")}</Label>
              <Textarea
                id="cancel-reason"
                value={reason}
                maxLength={500}
                rows={3}
                placeholder={t("cancel.reasonPlaceholder")}
                onChange={(event) => setReason(event.target.value)}
              />
            </div>
          )}
        </ModalBody>
        <ModalFooter>
          <ModalClose render={<Button variant="ghost" className="min-h-11" />}>
            {t("cancel.keep")}
          </ModalClose>
          <Button
            variant="destructive"
            className="min-h-11"
            disabled={hasStarted || cancel.isPending}
            onClick={() => cancel.mutate({ id: props.bookingId, reason })}
          >
            {cancel.isPending ? (
              <Spinner className="size-4" />
            ) : (
              t("cancel.submit")
            )}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
};
