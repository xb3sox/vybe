"use client";

import { useState } from "react";

import { formatMoney, formatNumber, useTranslation } from "@workspace/i18n";
import { divideRounded } from "@workspace/payments/pricing";
import {
  BPS_DENOMINATOR,
  HALALAS_PER_UNIT,
  HOST_SHARE_BPS,
} from "@workspace/shared/constants";

import { Field, Panel, TextInput, toInt } from "../lib/fields";

const HOST_FEE_BPS = BPS_DENOMINATOR - HOST_SHARE_BPS;
const LIMITS = { price: 50_000, guests: 50, sessions: 60 } as const;

const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), max);

/**
 * price × guests × sessions − Vybe's fee. An estimate from the host's own
 * numbers: no averages, no promises. Same integer maths as the real ledger.
 */
export const EarningsCalculator = ({ locale }: { readonly locale: string }) => {
  const { t } = useTranslation("host");
  const [price, setPrice] = useState("150");
  const [guests, setGuests] = useState("6");
  const [sessions, setSessions] = useState("4");

  const grossHalalas =
    clamp(toInt(price), LIMITS.price) *
    HALALAS_PER_UNIT *
    clamp(toInt(guests), LIMITS.guests) *
    clamp(toInt(sessions), LIMITS.sessions);
  const feeHalalas = divideRounded(
    grossHalalas * HOST_FEE_BPS,
    BPS_DENOMINATOR,
  );
  const money = (halalas: number) => formatMoney(halalas, { locale });
  const feePercent = formatNumber(HOST_FEE_BPS / BPS_DENOMINATOR, {
    locale,
    style: "percent",
  });

  const inputs = [
    {
      id: "calc-price",
      label: t("become.calc.price"),
      value: price,
      set: setPrice,
    },
    {
      id: "calc-guests",
      label: t("become.calc.guests"),
      value: guests,
      set: setGuests,
    },
    {
      id: "calc-sessions",
      label: t("become.calc.sessions"),
      value: sessions,
      set: setSessions,
    },
  ];

  return (
    <Panel className="gap-5">
      <div className="grid gap-4 sm:grid-cols-3">
        {inputs.map((input) => (
          <Field key={input.id} id={input.id} label={input.label}>
            <TextInput
              id={input.id}
              inputMode="numeric"
              dir="ltr"
              className="type-numeric text-start"
              value={input.value}
              maxLength={5}
              onChange={(event) =>
                input.set(event.target.value.replaceAll(/[^\d]/g, ""))
              }
            />
          </Field>
        ))}
      </div>

      <dl className="flex flex-col gap-2" aria-live="polite">
        <div className="type-body flex items-center justify-between gap-4">
          <dt className="text-muted-foreground">{t("become.calc.gross")}</dt>
          <dd className="type-numeric">{money(grossHalalas)}</dd>
        </div>
        <div className="type-body flex items-center justify-between gap-4">
          <dt className="text-muted-foreground">
            {t("become.calc.fee", { percent: feePercent })}
          </dt>
          <dd className="type-numeric">− {money(feeHalalas)}</dd>
        </div>
        <div className="flex items-center justify-between gap-4 border-t pt-3">
          <dt className="type-title text-foreground">{t("become.calc.net")}</dt>
          <dd className="font-heading type-numeric text-foreground text-2xl font-semibold">
            {money(grossHalalas - feeHalalas)}
          </dd>
        </div>
      </dl>
      <p className="type-caption text-muted-foreground">
        {t("become.calc.note")}
      </p>
    </Panel>
  );
};
