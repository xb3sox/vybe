"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { formatMoney, useTranslation } from "@workspace/i18n";
import { Button } from "@workspace/ui-web/button";
import { Spinner } from "@workspace/ui-web/spinner";
import { toast } from "@workspace/ui-web/toast";

import { hostMutations } from "../lib/api";
import { ReasonDialog } from "../lib/reason-dialog";

interface BookingActionsProps {
  readonly bookingId: string;
  readonly canComplete: boolean;
  readonly canCancel: boolean;
  readonly currency: string;
  readonly locale: string;
}

/** Mark attended (the earning becomes payable) or cancel with a full refund. */
export const BookingActions = (props: BookingActionsProps) => {
  const { t } = useTranslation("host");
  const router = useRouter();
  const money = (halalas: number) =>
    formatMoney(halalas, { locale: props.locale, currency: props.currency });

  const complete = useMutation({
    ...hostMutations.completeBooking,
    onSuccess: (result) => {
      toast.add({
        type: "success",
        title: t("bookings.complete.done", {
          amount: money(result.creditedHalalas),
        }),
      });
      router.refresh();
    },
  });
  const cancel = useMutation({
    ...hostMutations.cancelBooking,
    onSuccess: (result) => {
      toast.add({
        type: "success",
        title: t("bookings.cancel.done", {
          amount: money(result.refundedHalalas + result.pendingRefundHalalas),
        }),
      });
      router.refresh();
    },
  });

  if (!props.canComplete && !props.canCancel) return null;

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      {props.canComplete && (
        <Button
          size="lg"
          className="min-h-12"
          disabled={complete.isPending}
          onClick={() => complete.mutate(props.bookingId)}
        >
          {complete.isPending ? (
            <Spinner className="size-4" />
          ) : (
            t("bookings.complete.action")
          )}
        </Button>
      )}
      {props.canCancel && (
        <ReasonDialog
          id={`cancel-booking-${props.bookingId}`}
          trigger={t("bookings.cancel.open")}
          title={t("bookings.cancel.title")}
          description={t("bookings.cancel.description")}
          reasonLabel={t("bookings.cancel.reason")}
          reasonHint={t("bookings.cancel.reasonHint")}
          confirm={t("bookings.cancel.confirm")}
          keep={t("bookings.cancel.keep")}
          isPending={cancel.isPending}
          onConfirm={(reason) =>
            cancel.mutateAsync({ id: props.bookingId, reason })
          }
        />
      )}
    </div>
  );
};
