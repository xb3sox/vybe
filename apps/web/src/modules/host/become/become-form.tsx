"use client";

import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import {
  becomeHostSchema,
  CITY_KEYS,
  getCityLabel,
} from "@workspace/api/lib/host";
import { useTranslation } from "@workspace/i18n";
import { Button } from "@workspace/ui-web/button";
import { Spinner } from "@workspace/ui-web/spinner";

import { pathsConfig } from "~/config/paths";
import { trackEvent } from "~/lib/analytics/events";

import { hostMutations } from "../lib/api";
import { Field, SelectInput, TextArea, TextInput } from "../lib/fields";

interface BecomeFormProps {
  readonly locale: string;
  readonly defaultName: string;
  /** Where the new host lands (already localised). */
  readonly nextHref: string;
}

/** Profile basics, then the server promotes the account (audited). */
export const BecomeForm = ({
  locale,
  defaultName,
  nextHref,
}: BecomeFormProps) => {
  const { t } = useTranslation("host");
  const [values, setValues] = useState({
    displayName: defaultName,
    bioAr: "",
    bioEn: "",
    city: "Riyadh",
    phone: "",
  });
  const [showErrors, setShowErrors] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);

  const parsed = becomeHostSchema.safeParse(values);
  const invalid = new Set(
    parsed.success ? [] : parsed.error.issues.map((issue) => issue.path[0]),
  );
  const errorOf = (field: keyof typeof values) =>
    showErrors && invalid.has(field) ? t(`become.form.errors.${field}`) : null;
  const set = (field: keyof typeof values) => (value: string) =>
    setValues((current) => ({ ...current, [field]: value }));

  const become = useMutation({
    ...hostMutations.become,
    onSuccess: () => {
      void trackEvent("become_host", { city: values.city });
      setIsLeaving(true);
      /* Full load: the session now carries the HOST role. */
      window.location.assign(nextHref || pathsConfig.host.listings.new);
    },
  });
  const isBusy = become.isPending || isLeaving;

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setShowErrors(true);
        if (parsed.success) become.mutate(values);
      }}
    >
      <Field
        id="host-name"
        label={t("become.form.displayName")}
        hint={t("become.form.displayNameHint")}
        error={errorOf("displayName")}
      >
        <TextInput
          id="host-name"
          autoComplete="name"
          maxLength={60}
          value={values.displayName}
          aria-invalid={!!errorOf("displayName")}
          onChange={(event) => set("displayName")(event.target.value)}
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="host-city" label={t("become.form.city")}>
          <SelectInput
            id="host-city"
            value={values.city}
            onChange={(event) => set("city")(event.target.value)}
          >
            {CITY_KEYS.map((city) => (
              <option key={city} value={city}>
                {getCityLabel(city, locale)}
              </option>
            ))}
          </SelectInput>
        </Field>
        <Field
          id="host-phone"
          label={t("become.form.phone")}
          hint={t("become.form.phoneHint")}
          error={errorOf("phone")}
        >
          <TextInput
            id="host-phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            dir="ltr"
            className="text-start"
            placeholder="+966 5X XXX XXXX"
            maxLength={20}
            value={values.phone}
            aria-invalid={!!errorOf("phone")}
            onChange={(event) => set("phone")(event.target.value)}
          />
        </Field>
      </div>

      <Field
        id="host-bio-ar"
        label={t("become.form.bioAr")}
        hint={t("become.form.bioHint")}
      >
        <TextArea
          id="host-bio-ar"
          dir="rtl"
          lang="ar"
          maxLength={600}
          value={values.bioAr}
          onChange={(event) => set("bioAr")(event.target.value)}
        />
      </Field>
      <Field id="host-bio-en" label={t("become.form.bioEn")}>
        <TextArea
          id="host-bio-en"
          dir="ltr"
          lang="en"
          maxLength={600}
          value={values.bioEn}
          onChange={(event) => set("bioEn")(event.target.value)}
        />
      </Field>

      <Button
        type="submit"
        size="lg"
        className="min-h-12 w-full"
        disabled={isBusy}
      >
        {isBusy ? <Spinner className="size-4" /> : t("become.form.submit")}
      </Button>
      <p className="type-caption text-muted-foreground">
        {t("become.form.privacy")}
      </p>
    </form>
  );
};
