"use client";

import {
  CITY_KEYS,
  getCityLabel,
  MAX_GROUP_SIZE,
  MAX_LIST_ITEMS,
  MAX_PRICE_HALALAS,
} from "@workspace/api/lib/host";
import { formatMoney, formatNumber } from "@workspace/i18n";
import { divideRounded, quoteFor } from "@workspace/payments/pricing";
import {
  AudienceTag,
  BPS_DENOMINATOR,
  ExperienceCategory,
  HALALAS_PER_UNIT,
  HOST_SHARE_BPS,
} from "@workspace/shared/constants";

import { formatDuration } from "~/modules/experiences/lib/dates";

import {
  ChipToggle,
  Field,
  Panel,
  SelectInput,
  TextInput,
} from "../lib/fields";
import { BilingualField, errorFor, LinesEditor, NumberField } from "./parts";

import type { StepProps } from "./parts";

const DURATIONS = [30, 45, 60, 90, 120, 150, 180, 240, 300, 360, 480];
/** Tags a host can pick. "Everyone" is simply no tag. */
const AUDIENCE = [
  AudienceTag.FAMILIES,
  AudienceTag.WOMEN_ONLY,
  AudienceTag.MEN_ONLY,
  AudienceTag.KIDS,
  AudienceTag.GROUPS,
] as const;

export const BasicsStep = (props: StepProps) => {
  const { fields, update, locale, t } = props;
  const langs = { arLabel: t("wizard.arabic"), enLabel: t("wizard.english") };

  return (
    <div className="flex flex-col gap-6">
      <BilingualField
        id="title"
        label={t("wizard.basics.title")}
        hint={t("wizard.basics.titleHint")}
        ar={fields.titleAr}
        en={fields.titleEn}
        errorAr={errorFor(props, "titleAr")}
        errorEn={errorFor(props, "titleEn")}
        maxLength={80}
        {...langs}
        onChange={({ ar, en }) =>
          update({
            ...(ar === undefined ? {} : { titleAr: ar }),
            ...(en === undefined ? {} : { titleEn: en }),
          })
        }
      />
      <BilingualField
        id="tagline"
        label={t("wizard.basics.tagline")}
        hint={t("wizard.basics.taglineHint")}
        ar={fields.taglineAr}
        en={fields.taglineEn}
        maxLength={120}
        {...langs}
        onChange={({ ar, en }) =>
          update({
            ...(ar === undefined ? {} : { taglineAr: ar }),
            ...(en === undefined ? {} : { taglineEn: en }),
          })
        }
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="category" label={t("wizard.basics.category")}>
          <SelectInput
            id="category"
            value={fields.category}
            onChange={(event) =>
              update({
                category: event.target.value as typeof fields.category,
              })
            }
          >
            {Object.values(ExperienceCategory).map((category) => (
              <option key={category} value={category}>
                {t(`wizard.categories.${category}`)}
              </option>
            ))}
          </SelectInput>
        </Field>
        <Field id="city" label={t("wizard.basics.city")}>
          <SelectInput
            id="city"
            value={fields.city}
            onChange={(event) => update({ city: event.target.value })}
          >
            {CITY_KEYS.map((city) => (
              <option key={city} value={city}>
                {getCityLabel(city, locale)}
              </option>
            ))}
          </SelectInput>
        </Field>
      </div>
    </div>
  );
};

export const DetailsStep = (props: StepProps) => {
  const { fields, update, t } = props;
  const langs = { arLabel: t("wizard.arabic"), enLabel: t("wizard.english") };
  const toggle = (tag: (typeof AUDIENCE)[number]) =>
    update({
      audience: fields.audience.includes(tag)
        ? fields.audience.filter((item) => item !== tag)
        : [...fields.audience, tag].slice(0, 4),
    });

  return (
    <div className="flex flex-col gap-6">
      <BilingualField
        id="description"
        multiline
        label={t("wizard.details.description")}
        hint={t("wizard.details.descriptionHint")}
        ar={fields.descriptionAr}
        en={fields.descriptionEn}
        errorAr={errorFor(props, "descriptionAr")}
        errorEn={errorFor(props, "descriptionEn")}
        maxLength={4000}
        {...langs}
        onChange={({ ar, en }) =>
          update({
            ...(ar === undefined ? {} : { descriptionAr: ar }),
            ...(en === undefined ? {} : { descriptionEn: en }),
          })
        }
      />

      <Field
        id="district"
        label={t("wizard.details.district")}
        hint={t("wizard.details.districtHint")}
      >
        <TextInput
          id="district"
          maxLength={80}
          value={fields.district}
          onChange={(event) => update({ district: event.target.value })}
        />
      </Field>
      <BilingualField
        id="meeting"
        label={t("wizard.details.meetingPoint")}
        hint={t("wizard.details.meetingPointHint")}
        ar={fields.meetingPointAr}
        en={fields.meetingPointEn}
        errorAr={errorFor(props, "meetingPointAr")}
        errorEn={errorFor(props, "meetingPointEn")}
        maxLength={300}
        {...langs}
        onChange={({ ar, en }) =>
          update({
            ...(ar === undefined ? {} : { meetingPointAr: ar }),
            ...(en === undefined ? {} : { meetingPointEn: en }),
          })
        }
      />

      <fieldset className="flex flex-col gap-3">
        <legend className="type-title text-foreground mb-1">
          {t("wizard.details.included")}
        </legend>
        <p className="type-small text-muted-foreground -mt-1">
          {t("wizard.details.includedHint")}
        </p>
        <div className="grid gap-4 md:grid-cols-2">
          <LinesEditor
            id="included-ar"
            label={t("wizard.arabic")}
            lines={fields.includedAr}
            max={MAX_LIST_ITEMS}
            dir="rtl"
            lang="ar"
            addLabel={t("wizard.details.addLine")}
            removeLabel={(line) => t("wizard.details.removeLine", { line })}
            itemLabel={(line) => t("wizard.details.lineLabel", { line })}
            onChange={(includedAr) => update({ includedAr })}
          />
          <LinesEditor
            id="included-en"
            label={t("wizard.english")}
            lines={fields.includedEn}
            max={MAX_LIST_ITEMS}
            dir="ltr"
            lang="en"
            addLabel={t("wizard.details.addLine")}
            removeLabel={(line) => t("wizard.details.removeLine", { line })}
            itemLabel={(line) => t("wizard.details.lineLabel", { line })}
            error={errorFor(props, "includedEn")}
            onChange={(includedEn) => update({ includedEn })}
          />
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="type-title text-foreground mb-1">
          {t("wizard.details.audience")}
        </legend>
        <p className="type-small text-muted-foreground -mt-1">
          {t("wizard.details.audienceHint")}
        </p>
        <div className="flex flex-wrap gap-2">
          {AUDIENCE.map((tag) => (
            <ChipToggle
              key={tag}
              isOn={fields.audience.includes(tag)}
              onClick={() => toggle(tag)}
            >
              {t(`wizard.audience.${tag}`)}
            </ChipToggle>
          ))}
        </div>
      </fieldset>
    </div>
  );
};

export const PricingStep = (props: StepProps) => {
  const { fields, update, locale, t } = props;
  const money = (halalas: number) => formatMoney(halalas, { locale });
  const guestPays = quoteFor(fields.priceHalalas, 1).totalHalalas;
  const hostFee = divideRounded(
    fields.priceHalalas * (BPS_DENOMINATOR - HOST_SHARE_BPS),
    BPS_DENOMINATOR,
  );
  const hint = (min: number, max: number) =>
    t("wizard.pricing.range", {
      min: formatNumber(min, { locale }),
      max: formatNumber(max, { locale }),
    });

  return (
    <div className="flex flex-col gap-6">
      <NumberField
        id="price"
        label={t("wizard.pricing.price")}
        hint={t("wizard.pricing.priceHint")}
        error={errorFor(props, "priceHalalas")}
        value={fields.priceHalalas / HALALAS_PER_UNIT}
        min={0}
        max={MAX_PRICE_HALALAS / HALALAS_PER_UNIT}
        suffix={t("wizard.pricing.sar")}
        onChange={(riyals) =>
          update({ priceHalalas: riyals * HALALAS_PER_UNIT })
        }
      />
      <Panel className="gap-2" aria-live="polite">
        <div className="type-body flex justify-between gap-4">
          <span className="text-muted-foreground">
            {t("wizard.pricing.guestPays")}
          </span>
          <span className="type-numeric">{money(guestPays)}</span>
        </div>
        <div className="type-body flex justify-between gap-4">
          <span className="text-foreground font-medium">
            {t("wizard.pricing.youEarn")}
          </span>
          <span className="type-numeric font-medium">
            {money(fields.priceHalalas - hostFee)}
          </span>
        </div>
        <p className="type-caption text-muted-foreground">
          {t("wizard.pricing.feeNote")}
        </p>
      </Panel>

      <Field id="duration" label={t("wizard.pricing.duration")}>
        <SelectInput
          id="duration"
          value={fields.durationMinutes}
          onChange={(event) =>
            update({ durationMinutes: Number(event.target.value) })
          }
        >
          {[...new Set([...DURATIONS, fields.durationMinutes])]
            .sort((a, b) => a - b)
            .map((minutes) => (
              <option key={minutes} value={minutes}>
                {formatDuration(minutes, locale)}
              </option>
            ))}
        </SelectInput>
      </Field>

      <div className="grid grid-cols-2 gap-4">
        <NumberField
          id="min-guests"
          label={t("wizard.pricing.minGuests")}
          hint={hint(1, MAX_GROUP_SIZE)}
          value={fields.minGuests}
          min={1}
          max={MAX_GROUP_SIZE}
          onChange={(minGuests) => update({ minGuests })}
        />
        <NumberField
          id="max-guests"
          label={t("wizard.pricing.maxGuests")}
          hint={hint(1, MAX_GROUP_SIZE)}
          error={errorFor(props, "maxGuests")}
          value={fields.maxGuests}
          min={1}
          max={MAX_GROUP_SIZE}
          onChange={(maxGuests) => update({ maxGuests })}
        />
      </div>

      <Panel className="gap-2">
        <h3 className="type-title text-foreground">
          {t("wizard.pricing.policyTitle")}
        </h3>
        <p className="type-body text-muted-foreground text-pretty">
          {t("wizard.pricing.policyBody")}
        </p>
      </Panel>
    </div>
  );
};
