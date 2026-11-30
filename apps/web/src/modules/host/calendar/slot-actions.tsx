"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { MAX_SLOT_CAPACITY } from "@workspace/api/lib/host";
import { formatMoney, useTranslation } from "@workspace/i18n";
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

import { hostMutations } from "../lib/api";
import { Field, TextInput, toInt } from "../lib/fields";
import { ReasonDialog } from "../lib/reason-dialog";
import { SlotPrice } from "./slot-price";

interface SlotActionsProps {
  readonly slotId: string;
  readonly capacity: number;
  readonly booked: number;
  /** The session's own price, or null = the listing price. */
  readonly priceHalalas: number | null;
  readonly listingPriceHalalas: number;
  readonly currency: string;
  readonly locale: string;
}

/** Change the seats or the price of a session, or cancel it (everyone is refunded in full). */
export const SlotActions = ({
  slotId,
  capacity,
  booked,
  priceHalalas,
  listingPriceHalalas,
  currency,
  locale,
}: SlotActionsProps) => {
  const { t } = useTranslation("host");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [seats, setSeats] = useState(String(capacity));
  const next = toInt(seats);
  const minimum = Math.max(1, booked);
  const isValid = next >= minimum && next <= MAX_SLOT_CAPACITY;

  const update = useMutation({
    ...hostMutations.updateSlot,
    onSuccess: () => {
      toast.add({ type: "success", title: t("calendar.capacity.done") });
      setOpen(false);
      router.refresh();
    },
  });
  const cancel = useMutation({
    ...hostMutations.cancelSlot,
    onSuccess: (result) => {
      toast.add({
        type: result.failed > 0 ? "warning" : "success",
        title:
          result.cancelledBookings === 0
            ? t("calendar.cancel.doneEmpty")
            : t("calendar.cancel.done", {
                count: result.cancelledBookings,
                amount: formatMoney(result.refundedHalalas, { locale }),
              }),
      });
      router.refresh();
    },
  });

  return (
    <div className="flex flex-wrap items-center gap-1">
      <Modal
        open={open}
        dialog={{ onOpenChange: setOpen }}
        drawer={{ onOpenChange: setOpen }}
      >
        <ModalTrigger render={<Button variant="ghost" className="min-h-11" />}>
          {t("calendar.capacity.open")}
        </ModalTrigger>
        <ModalContent>
          <ModalHeader>
            <ModalTitle>{t("calendar.capacity.title")}</ModalTitle>
            <ModalDescription>
              {t("calendar.capacity.description", { booked })}
            </ModalDescription>
          </ModalHeader>
          <ModalBody>
            <Field
              id={`capacity-${slotId}`}
              label={t("calendar.add.capacity")}
              error={
                isValid
                  ? null
                  : t("calendar.capacity.range", {
                      min: minimum,
                      max: MAX_SLOT_CAPACITY,
                    })
              }
            >
              <TextInput
                id={`capacity-${slotId}`}
                inputMode="numeric"
                dir="ltr"
                className="type-numeric text-start"
                maxLength={3}
                value={seats}
                aria-invalid={!isValid}
                onChange={(event) =>
                  setSeats(event.target.value.replaceAll(/[^\d]/g, ""))
                }
              />
            </Field>
          </ModalBody>
          <ModalFooter>
            <ModalClose
              render={<Button variant="ghost" className="min-h-11" />}
            >
              {t("calendar.add.close")}
            </ModalClose>
            <Button
              className="min-h-11"
              disabled={!isValid || update.isPending}
              onClick={() => update.mutate({ id: slotId, capacity: next })}
            >
              {update.isPending ? (
                <Spinner className="size-4" />
              ) : (
                t("calendar.capacity.save")
              )}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      <SlotPrice
        slotId={slotId}
        priceHalalas={priceHalalas}
        listingPriceHalalas={listingPriceHalalas}
        currency={currency}
        locale={locale}
      />

      <ReasonDialog
        id={`cancel-${slotId}`}
        trigger={t("calendar.cancel.open")}
        title={t("calendar.cancel.title")}
        description={
          booked > 0
            ? t("calendar.cancel.description", { booked })
            : t("calendar.cancel.descriptionEmpty")
        }
        reasonLabel={t("calendar.cancel.reason")}
        reasonHint={t("calendar.cancel.reasonHint")}
        confirm={t("calendar.cancel.confirm")}
        keep={t("calendar.cancel.keep")}
        isPending={cancel.isPending}
        onConfirm={(reason) => cancel.mutateAsync({ id: slotId, reason })}
      />
    </div>
  );
};
