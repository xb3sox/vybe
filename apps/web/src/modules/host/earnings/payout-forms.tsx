"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { payoutDestinationSchema } from "@workspace/api/lib/host";
import { formatMoney, useTranslation } from "@workspace/i18n";
import { Button } from "@workspace/ui-web/button";
import { Spinner } from "@workspace/ui-web/spinner";
import { toast } from "@workspace/ui-web/toast";

import { hostMutations } from "../lib/api";
import { Field, halalasToSar, sarToHalalas, TextInput } from "../lib/fields";

interface DestinationFormProps {
  readonly current: { holderName: string; label: string } | null;
}

/** Saudi IBAN for payouts. Only a masked label ever comes back from the server. */
export const DestinationForm = ({ current }: DestinationFormProps) => {
  const { t } = useTranslation("host");
  const router = useRouter();
  const [isEditing, setIsEditing] = useState(!current);
  const [holderName, setHolderName] = useState(current?.holderName ?? "");
  const [iban, setIban] = useState("");
  const [showErrors, setShowErrors] = useState(false);

  const parsed = payoutDestinationSchema.safeParse({ holderName, iban });
  const invalid = new Set(
    parsed.success ? [] : parsed.error.issues.map((issue) => issue.path[0]),
  );

  const save = useMutation({
    ...hostMutations.saveDestination,
    onSuccess: () => {
      toast.add({ type: "success", title: t("earnings.destination.saved") });
      setIban("");
      setIsEditing(false);
      setShowErrors(false);
      router.refresh();
    },
  });

  if (!isEditing && current) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <p className="type-body text-foreground">{current.holderName}</p>
          <p className="type-numeric type-small text-muted-foreground">
            <bdi dir="ltr">{current.label}</bdi>
          </p>
        </div>
        <Button
          variant="outline"
          className="min-h-11"
          onClick={() => setIsEditing(true)}
        >
          {t("earnings.destination.change")}
        </Button>
      </div>
    );
  }

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setShowErrors(true);
        if (parsed.success) save.mutate({ holderName, iban });
      }}
    >
      <Field
        id="iban-holder"
        label={t("earnings.destination.holder")}
        hint={t("earnings.destination.holderHint")}
        error={
          showErrors && invalid.has("holderName")
            ? t("earnings.destination.holderError")
            : null
        }
      >
        <TextInput
          id="iban-holder"
          autoComplete="name"
          maxLength={80}
          value={holderName}
          onChange={(event) => setHolderName(event.target.value)}
        />
      </Field>
      <Field
        id="iban"
        label={t("earnings.destination.iban")}
        hint={t("earnings.destination.ibanHint")}
        error={
          showErrors && invalid.has("iban")
            ? t("earnings.destination.ibanError")
            : null
        }
      >
        <TextInput
          id="iban"
          dir="ltr"
          className="type-numeric text-start uppercase"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="SA00 0000 0000 0000 0000 0000"
          maxLength={34}
          value={iban}
          onChange={(event) => setIban(event.target.value)}
        />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="min-h-11" disabled={save.isPending}>
          {save.isPending ? (
            <Spinner className="size-4" />
          ) : (
            t("earnings.destination.save")
          )}
        </Button>
        {current && (
          <Button
            type="button"
            variant="ghost"
            className="min-h-11"
            onClick={() => setIsEditing(false)}
          >
            {t("earnings.destination.cancel")}
          </Button>
        )}
      </div>
    </form>
  );
};

interface PayoutFormProps {
  readonly availableHalalas: number;
  readonly minPayoutHalalas: number;
  readonly currency: string;
  readonly locale: string;
}

const newKey = () => crypto.randomUUID();

/**
 * Asks for a payout (the whole balance by default). One key per amount, reused
 * on retry, so a double tap or a flaky network never reserves twice.
 */
export const PayoutForm = (props: PayoutFormProps) => {
  const { t } = useTranslation("host");
  const router = useRouter();
  const [amount, setAmount] = useState(halalasToSar(props.availableHalalas));
  const [keys, setKeys] = useState<Record<number, string>>({});
  const money = (halalas: number) =>
    formatMoney(halalas, { locale: props.locale, currency: props.currency });

  const amountHalalas = sarToHalalas(amount);
  const isValid =
    amountHalalas >= props.minPayoutHalalas &&
    amountHalalas <= props.availableHalalas;

  const request = useMutation({
    ...hostMutations.requestPayout,
    onSuccess: (payout) => {
      toast.add({
        type: "success",
        title: t("earnings.request.done", {
          amount: money(payout.amountHalalas),
        }),
      });
      router.refresh();
    },
  });

  const handleSubmit = () => {
    const idempotencyKey = keys[amountHalalas] ?? newKey();
    setKeys((current) => ({ ...current, [amountHalalas]: idempotencyKey }));
    request.mutate({ amountHalalas, idempotencyKey });
  };

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (isValid) handleSubmit();
      }}
    >
      <Field
        id="payout-amount"
        label={t("earnings.request.amount")}
        hint={t("earnings.request.hint", {
          min: money(props.minPayoutHalalas),
          max: money(props.availableHalalas),
        })}
        error={
          amount !== "" && !isValid
            ? t("earnings.request.range", {
                min: money(props.minPayoutHalalas),
                max: money(props.availableHalalas),
              })
            : null
        }
      >
        <TextInput
          id="payout-amount"
          inputMode="decimal"
          dir="ltr"
          className="type-numeric text-start"
          maxLength={10}
          value={amount}
          aria-invalid={amount !== "" && !isValid}
          onChange={(event) =>
            setAmount(event.target.value.replaceAll(/[^\d.]/g, ""))
          }
        />
      </Field>
      <Button
        type="submit"
        size="lg"
        className="min-h-12"
        disabled={!isValid || request.isPending}
      >
        {request.isPending ? (
          <Spinner className="size-4" />
        ) : (
          t("earnings.request.submit", { amount: money(amountHalalas) })
        )}
      </Button>
    </form>
  );
};
