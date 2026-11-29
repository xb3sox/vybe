"use client";

import { useState } from "react";

import { Button } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

import { Field, TextArea, TextInput, toInt } from "../lib/fields";

import type { ListingField, ListingFields } from "@workspace/api/lib/host";
import type { TFunction } from "@workspace/i18n";

export interface StepProps {
  readonly fields: ListingFields;
  readonly update: (patch: Partial<ListingFields>) => void;
  /** Fields of this step that still stop the listing from being submitted. */
  readonly issues: ListingField[];
  readonly showErrors: boolean;
  readonly locale: string;
  readonly t: TFunction<"host">;
}

/** The error line for a field, once the host tried to move on. */
export const errorFor = (
  { issues, showErrors, t }: Pick<StepProps, "issues" | "showErrors" | "t">,
  field: ListingField,
) =>
  showErrors && issues.includes(field) ? t(`wizard.errors.${field}`) : null;

interface BilingualProps {
  readonly id: string;
  readonly label: string;
  readonly hint?: string;
  readonly ar: string;
  readonly en: string;
  readonly errorAr?: string | null;
  readonly errorEn?: string | null;
  readonly maxLength: number;
  readonly multiline?: boolean;
  readonly arLabel: string;
  readonly enLabel: string;
  readonly onChange: (value: { ar?: string; en?: string }) => void;
}

/** One piece of text in both languages: Arabic first, English beside it on wide screens. */
export const BilingualField = (props: BilingualProps) => {
  const Control = props.multiline ? TextArea : TextInput;

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="type-title text-foreground mb-1">{props.label}</legend>
      {props.hint && (
        <p className="type-small text-muted-foreground -mt-1">{props.hint}</p>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        <Field
          id={`${props.id}-ar`}
          label={props.arLabel}
          error={props.errorAr}
        >
          <Control
            id={`${props.id}-ar`}
            dir="rtl"
            lang="ar"
            maxLength={props.maxLength}
            value={props.ar}
            aria-invalid={!!props.errorAr}
            onChange={(event) => props.onChange({ ar: event.target.value })}
          />
        </Field>
        <Field
          id={`${props.id}-en`}
          label={props.enLabel}
          error={props.errorEn}
        >
          <Control
            id={`${props.id}-en`}
            dir="ltr"
            lang="en"
            maxLength={props.maxLength}
            value={props.en}
            aria-invalid={!!props.errorEn}
            onChange={(event) => props.onChange({ en: event.target.value })}
          />
        </Field>
      </div>
    </fieldset>
  );
};

interface NumberFieldProps {
  readonly id: string;
  readonly label: string;
  readonly hint?: string;
  readonly error?: string | null;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly suffix?: string;
  readonly onChange: (value: number) => void;
}

/**
 * A whole number. The text is the host's; only values inside the limits are
 * passed on, so a half-typed number never reaches the draft.
 */
export const NumberField = (props: NumberFieldProps) => {
  const [text, setText] = useState(String(props.value));
  const isOutOfRange =
    text !== "" && (toInt(text, -1) < props.min || toInt(text, -1) > props.max);

  return (
    <Field
      id={props.id}
      label={props.label}
      hint={props.hint}
      error={props.error ?? (isOutOfRange ? props.hint : null)}
    >
      <div className="relative">
        <TextInput
          id={props.id}
          inputMode="numeric"
          dir="ltr"
          className="type-numeric text-start"
          value={text}
          maxLength={6}
          aria-invalid={!!props.error || isOutOfRange}
          onChange={(event) => {
            const next = event.target.value.replaceAll(/[^\d]/g, "");
            setText(next);
            const parsed = toInt(next, -1);
            if (parsed >= props.min && parsed <= props.max) {
              props.onChange(parsed);
            }
          }}
          onBlur={() => setText(String(props.value))}
        />
        {props.suffix && (
          <span className="type-small text-muted-foreground pointer-events-none absolute end-3 top-1/2 -translate-y-1/2">
            {props.suffix}
          </span>
        )}
      </div>
    </Field>
  );
};

interface LinesProps {
  readonly id: string;
  readonly label: string;
  readonly lines: string[];
  readonly max: number;
  readonly dir: "rtl" | "ltr";
  readonly lang: "ar" | "en";
  readonly addLabel: string;
  readonly removeLabel: (line: number) => string;
  readonly itemLabel: (line: number) => string;
  readonly error?: string | null;
  readonly onChange: (lines: string[]) => void;
}

/** A short list ("what is included"), one line per item. */
export const LinesEditor = (props: LinesProps) => (
  <div className="flex flex-col gap-2">
    <p className="type-small text-foreground font-medium">{props.label}</p>
    {props.lines.map((line, index) => (
      // eslint-disable-next-line react/no-array-index-key -- rows have no identity but their position
      <div key={index} className="flex gap-2">
        <TextInput
          id={`${props.id}-${index}`}
          aria-label={props.itemLabel(index + 1)}
          dir={props.dir}
          lang={props.lang}
          maxLength={120}
          value={line}
          onChange={(event) =>
            props.onChange(
              props.lines.map((item, at) =>
                at === index ? event.target.value : item,
              ),
            )
          }
        />
        <Button
          type="button"
          variant="ghost"
          size="icon-lg"
          className="shrink-0"
          aria-label={props.removeLabel(index + 1)}
          onClick={() =>
            props.onChange(props.lines.filter((_, at) => at !== index))
          }
        >
          <Icons.X aria-hidden />
        </Button>
      </div>
    ))}
    {props.error && (
      <p role="alert" className="type-caption text-destructive">
        {props.error}
      </p>
    )}
    {props.lines.length < props.max && (
      <Button
        type="button"
        variant="outline"
        className="min-h-11 self-start"
        onClick={() => props.onChange([...props.lines, ""])}
      >
        <Icons.Plus aria-hidden />
        {props.addLabel}
      </Button>
    )}
  </div>
);
