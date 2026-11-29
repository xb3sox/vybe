"use client";

import { useRouter } from "next/navigation";

interface GetFormProps extends Omit<
  React.ComponentProps<"form">,
  "action" | "method"
> {
  /** Path the search lives at, already in the page language. */
  readonly action: string;
}

/**
 * A plain GET form, so search works before JavaScript loads. Once it has, the
 * submit is tidied up: empty fields are left out of the URL and repeated
 * fields (checkbox groups) are joined, so links stay short and shareable.
 */
export const GetForm = ({ action, onSubmit, ...props }: GetFormProps) => {
  const router = useRouter();

  return (
    <form
      {...props}
      action={action}
      method="get"
      onSubmit={(event) => {
        onSubmit?.(event);
        if (event.defaultPrevented) return;
        event.preventDefault();

        const values = new Map<string, string[]>();
        for (const [key, value] of new FormData(event.currentTarget)) {
          if (typeof value !== "string" || !value.trim()) continue;
          values.set(key, [...(values.get(key) ?? []), value.trim()]);
        }

        const params = new URLSearchParams(
          [...values].map(([key, list]) => [key, list.join(",")]),
        );
        const query = params.toString();

        router.push(query ? `${action}?${query}` : action);
      }}
    />
  );
};
