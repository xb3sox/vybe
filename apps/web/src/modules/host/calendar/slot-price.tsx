"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";

import {
  MAX_PRICE_HALALAS,
  MIN_PRICE_HALALAS,
  updateSlotPriceSchema,
} from "@workspace/api/lib/host";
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
import {
  Field,
  halalasToSar,
  optionalSarToHalalas,
  TextInput,
} from "../lib/fields";

interface SlotPriceProps {
  readonly slotId: string;
  /** The session's own price, or null = the listing price. */
  readonly priceHalalas: number | null;
  readonly listingPriceHalalas: number;
  readonly currency: string;
  readonly locale: string;
}

/**
 * Sets this one session's price per person (or goes back to the listing
 * price). Bookings already made keep the price they paid.
 */
export const SlotPrice = ({
  slotId,
  priceHalalas,
  listingPriceHalalas,
  currency,
  locale,
}: SlotPriceProps) => {
  const { t } = useTranslation("host");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [price, setPrice] = useState(
    priceHalalas === null ? "" : halalasToSar(priceHalalas),
  );
  const money = (halalas: number) => formatMoney(halalas, { locale, currency });
  const next = optionalSarToHalalas(price);
  const isValid =
    next !== null &&
    updateSlotPriceSchema.safeParse({ priceHalalas: next }).success;

  const update = useMutation({
    ...hostMutations.updateSlotPrice,
    onSuccess: () => {
      toast.add({ type: "success", title: t("calendar.price.done") });
      setOpen(false);
      router.refresh();
    },
  });

  return (
    <Modal
      open={open}
      dialog={{ onOpenChange: setOpen }}
      drawer={{ onOpenChange: setOpen }}
    >
      <ModalTrigger render={<Button variant="ghost" className="min-h-11" />}>
        {t("calendar.price.open")}
      </ModalTrigger>
      <ModalContent>
        <ModalHeader>
          <ModalTitle>{t("calendar.price.title")}</ModalTitle>
          <ModalDescription>
            {t("calendar.price.description", {
              price: money(listingPriceHalalas),
            })}
          </ModalDescription>
        </ModalHeader>
        <ModalBody>
          <Field
            id={`price-${slotId}`}
            label={t("calendar.price.label")}
            error={
              isValid || price.trim() === ""
                ? null
                : t("calendar.price.range", {
                    min: money(MIN_PRICE_HALALAS),
                    max: money(MAX_PRICE_HALALAS),
                  })
            }
          >
            <TextInput
              id={`price-${slotId}`}
              inputMode="decimal"
              dir="ltr"
              className="type-numeric text-start"
              maxLength={10}
              value={price}
              aria-invalid={!isValid && price.trim() !== ""}
              onChange={(event) =>
                setPrice(event.target.value.replaceAll(/[^\d.]/g, ""))
              }
            />
          </Field>
        </ModalBody>
        <ModalFooter>
          <ModalClose render={<Button variant="ghost" className="min-h-11" />}>
            {t("calendar.add.close")}
          </ModalClose>
          {priceHalalas !== null && (
            <Button
              variant="outline"
              className="min-h-11"
              disabled={update.isPending}
              onClick={() => update.mutate({ id: slotId, priceHalalas: null })}
            >
              {t("calendar.price.reset")}
            </Button>
          )}
          <Button
            className="min-h-11"
            disabled={!isValid || update.isPending}
            onClick={() =>
              next !== null && update.mutate({ id: slotId, priceHalalas: next })
            }
          >
            {update.isPending ? (
              <Spinner className="size-4" />
            ) : (
              t("calendar.price.save")
            )}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
};
