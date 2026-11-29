"use client";

import { buttonVariants } from "@workspace/ui-web/button";

import { NativeSelect } from "../components/fields";
import { GetForm } from "../components/get-form";

interface SortSelectProps {
  readonly action: string;
  readonly label: string;
  readonly applyLabel: string;
  readonly value: string;
  readonly options: { value: string; label: string }[];
  /** The other filters, carried along as hidden fields. */
  readonly params: [string, string][];
}

/** Sort control: submits on change, and still works as a plain form without JavaScript. */
export const SortSelect = ({
  action,
  label,
  applyLabel,
  value,
  options,
  params,
}: SortSelectProps) => (
  <GetForm action={action} className="flex items-center gap-2">
    {params.map(([key, item]) => (
      <input key={key} type="hidden" name={key} value={item} />
    ))}
    <label htmlFor="sort" className="sr-only">
      {label}
    </label>
    <NativeSelect
      id="sort"
      name="sort"
      key={value}
      defaultValue={value}
      aria-label={label}
      className="w-auto min-w-44"
      onChange={(event) => event.currentTarget.form?.requestSubmit()}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </NativeSelect>
    <noscript>
      <button
        type="submit"
        className={buttonVariants({ variant: "outline", className: "h-11" })}
      >
        {applyLabel}
      </button>
    </noscript>
  </GetForm>
);
