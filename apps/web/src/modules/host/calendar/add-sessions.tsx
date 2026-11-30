"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";

import {
  addDays,
  createSlotsSchema,
  expandSlotDays,
  MAX_SLOT_CAPACITY,
  MAX_SLOTS_PER_REQUEST,
  MIN_PRICE_HALALAS,
} from "@workspace/api/lib/host";
import { formatMoney, formatNumber, useTranslation } from "@workspace/i18n";
import { Button } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";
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
import { Switch } from "@workspace/ui-web/switch";
import { toast } from "@workspace/ui-web/toast";

import { hostMutations } from "../lib/api";
import {
  ChipToggle,
  Field,
  optionalSarToHalalas,
  SelectInput,
  TextInput,
  toInt,
} from "../lib/fields";

export interface SessionListing {
  readonly id: string;
  readonly title: string;
}

interface AddSessionsProps {
  readonly listings: SessionListing[];
  readonly defaultListingId?: string;
  /** Today in Riyadh (YYYY-MM-DD): the earliest day a session can be on. */
  readonly today: string;
  readonly locale: string;
  /** Sunday-first short weekday names in the page language. */
  readonly weekdayNames: string[];
}

/** One session, or the same time repeated on chosen weekdays until a date. */
export const AddSessions = (props: AddSessionsProps) => {
  const { t } = useTranslation("host");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [experienceId, setExperienceId] = useState(
    props.defaultListingId ?? props.listings[0]?.id ?? "",
  );
  const [date, setDate] = useState(addDays(props.today, 1));
  const [time, setTime] = useState("18:00");
  const [capacity, setCapacity] = useState("8");
  /* Empty = the listing price. */
  const [price, setPrice] = useState("");
  const [isRepeating, setIsRepeating] = useState(false);
  const [weekdays, setWeekdays] = useState<number[]>([5, 6]);
  const [until, setUntil] = useState(addDays(props.today, 28));

  const input = {
    experienceId,
    date,
    time,
    capacity: toInt(capacity),
    priceHalalas: optionalSarToHalalas(price),
    ...(isRepeating ? { repeat: { weekdays, until } } : {}),
  };
  const parsed = createSlotsSchema.safeParse(input);
  const days = parsed.success
    ? expandSlotDays(date, isRepeating ? { weekdays, until } : undefined)
    : [];
  const isTooMany = days.length > MAX_SLOTS_PER_REQUEST;
  const isValid = parsed.success && days.length > 0 && !isTooMany;

  const create = useMutation({
    ...hostMutations.createSlots,
    onSuccess: (result) => {
      toast.add({
        type: "success",
        title:
          result.skipped > 0
            ? t("calendar.add.doneSkipped", {
                count: result.created.length,
                skipped: result.skipped,
              })
            : t("calendar.add.done", { count: result.created.length }),
      });
      setOpen(false);
      router.refresh();
    },
  });

  const toggleDay = (weekday: number) =>
    setWeekdays((current) =>
      current.includes(weekday)
        ? current.filter((item) => item !== weekday)
        : [...current, weekday],
    );

  return (
    <Modal
      open={open}
      dialog={{ onOpenChange: setOpen }}
      drawer={{ onOpenChange: setOpen }}
    >
      <ModalTrigger render={<Button className="min-h-11" />}>
        <Icons.Plus aria-hidden />
        {t("calendar.add.open")}
      </ModalTrigger>
      <ModalContent>
        <ModalHeader>
          <ModalTitle>{t("calendar.add.title")}</ModalTitle>
          <ModalDescription>{t("calendar.add.description")}</ModalDescription>
        </ModalHeader>
        <ModalBody className="flex flex-col gap-4">
          <Field id="slot-listing" label={t("calendar.add.listing")}>
            <SelectInput
              id="slot-listing"
              value={experienceId}
              onChange={(event) => setExperienceId(event.target.value)}
            >
              {props.listings.map((listing) => (
                <option key={listing.id} value={listing.id}>
                  {listing.title}
                </option>
              ))}
            </SelectInput>
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field id="slot-date" label={t("calendar.add.date")}>
              <TextInput
                id="slot-date"
                type="date"
                min={props.today}
                value={date}
                onChange={(event) => setDate(event.target.value)}
              />
            </Field>
            <Field
              id="slot-time"
              label={t("calendar.add.time")}
              hint={t("calendar.add.timeHint")}
            >
              <TextInput
                id="slot-time"
                type="time"
                step={300}
                value={time}
                onChange={(event) => setTime(event.target.value)}
              />
            </Field>
          </div>

          <Field
            id="slot-capacity"
            label={t("calendar.add.capacity")}
            hint={t("calendar.add.capacityHint", { max: MAX_SLOT_CAPACITY })}
          >
            <TextInput
              id="slot-capacity"
              inputMode="numeric"
              dir="ltr"
              className="type-numeric text-start"
              maxLength={3}
              value={capacity}
              onChange={(event) =>
                setCapacity(event.target.value.replaceAll(/[^\d]/g, ""))
              }
            />
          </Field>

          <Field
            id="slot-price"
            label={t("calendar.add.price")}
            hint={t("calendar.add.priceHint", {
              min: formatMoney(MIN_PRICE_HALALAS, { locale: props.locale }),
            })}
          >
            <TextInput
              id="slot-price"
              inputMode="decimal"
              dir="ltr"
              className="type-numeric text-start"
              maxLength={10}
              value={price}
              onChange={(event) =>
                setPrice(event.target.value.replaceAll(/[^\d.]/g, ""))
              }
            />
          </Field>

          <label className="flex min-h-11 items-center justify-between gap-3">
            <span className="type-body text-foreground">
              {t("calendar.add.repeat")}
            </span>
            <Switch checked={isRepeating} onCheckedChange={setIsRepeating} />
          </label>

          {isRepeating && (
            <>
              <fieldset className="flex flex-col gap-2">
                <legend className="type-small text-foreground mb-2 font-medium">
                  {t("calendar.add.weekdays")}
                </legend>
                <div className="flex flex-wrap gap-2">
                  {props.weekdayNames.map((name, weekday) => (
                    <ChipToggle
                      key={name}
                      isOn={weekdays.includes(weekday)}
                      onClick={() => toggleDay(weekday)}
                    >
                      {name}
                    </ChipToggle>
                  ))}
                </div>
              </fieldset>
              <Field id="slot-until" label={t("calendar.add.until")}>
                <TextInput
                  id="slot-until"
                  type="date"
                  min={date}
                  value={until}
                  onChange={(event) => setUntil(event.target.value)}
                />
              </Field>
            </>
          )}

          <p role="status" className="type-small text-muted-foreground">
            {isTooMany
              ? t("calendar.add.tooMany", { max: MAX_SLOTS_PER_REQUEST })
              : !parsed.success || days.length === 0
                ? t("calendar.add.invalid")
                : t("calendar.add.summary", {
                    count: formatNumber(days.length, { locale: props.locale }),
                  })}
          </p>
        </ModalBody>
        <ModalFooter>
          <ModalClose render={<Button variant="ghost" className="min-h-11" />}>
            {t("calendar.add.close")}
          </ModalClose>
          <Button
            className="min-h-11"
            disabled={!isValid || create.isPending}
            onClick={() => parsed.success && create.mutate(parsed.data)}
          >
            {create.isPending ? (
              <Spinner className="size-4" />
            ) : (
              t("calendar.add.submit")
            )}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
};
