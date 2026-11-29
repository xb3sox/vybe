import { cn } from "@workspace/ui";
import { buttonVariants } from "@workspace/ui-web/button";
import { Input } from "@workspace/ui-web/input";
import { Label } from "@workspace/ui-web/label";

import { TurboLink } from "~/modules/common/turbo-link";

export interface FilterField {
  readonly name: string;
  readonly label: string;
  readonly value?: string;
  readonly type?: "text" | "date" | "select";
  readonly placeholder?: string;
  readonly options?: readonly { value: string; label: string }[];
}

interface FilterFormProps {
  readonly action: string;
  readonly fields: readonly FilterField[];
  /** Params that stay while filtering (the active tab, for example). */
  readonly keep?: Record<string, string | undefined>;
  readonly labels: { readonly apply: string; readonly reset: string };
}

const selectClass =
  "border-input bg-background text-foreground h-11 w-full rounded-md border px-3 text-sm";

/** A GET form: the filters live in the URL, so it works without JavaScript. */
export const FilterForm = ({
  action,
  fields,
  keep = {},
  labels,
}: FilterFormProps) => (
  <form
    action={action}
    method="get"
    className="bg-card grid gap-3 rounded-xl border p-4 sm:grid-cols-2 lg:grid-cols-4"
  >
    {Object.entries(keep).map(([name, value]) =>
      value ? (
        <input key={name} type="hidden" name={name} value={value} />
      ) : null,
    )}
    {fields.map((field) => (
      <div key={field.name} className="flex min-w-0 flex-col gap-1.5">
        <Label htmlFor={`f-${field.name}`} className="type-small">
          {field.label}
        </Label>
        {field.type === "select" ? (
          <select
            id={`f-${field.name}`}
            name={field.name}
            defaultValue={field.value ?? ""}
            className={selectClass}
          >
            {field.options?.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        ) : (
          <Input
            id={`f-${field.name}`}
            name={field.name}
            type={field.type ?? "text"}
            defaultValue={field.value}
            placeholder={field.placeholder}
            className="h-11"
          />
        )}
      </div>
    ))}
    <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-4">
      <button type="submit" className={cn(buttonVariants(), "h-11")}>
        {labels.apply}
      </button>
      <TurboLink
        href={action}
        className={cn(buttonVariants({ variant: "ghost" }), "h-11")}
      >
        {labels.reset}
      </TurboLink>
    </div>
  </form>
);
