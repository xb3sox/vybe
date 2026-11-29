import { cn } from "@workspace/ui";
import { Icons } from "@workspace/ui-web/icons";

/*
 * Native form controls styled for the search forms. Native on purpose: they
 * work before (and without) JavaScript and open the platform pickers on phones.
 */

export const controlClass =
  "border-input bg-card text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 h-11 w-full min-w-0 rounded-lg border px-3 text-base outline-none transition-shadow duration-150 focus-visible:ring-[3px]";

export const FieldLabel = ({
  className,
  htmlFor,
  ...props
}: React.ComponentProps<"label"> & { readonly htmlFor: string }) => (
  <label
    htmlFor={htmlFor}
    className={cn("type-small text-foreground font-medium", className)}
    {...props}
  />
);

export const NativeSelect = ({
  className,
  children,
  ...props
}: React.ComponentProps<"select">) => (
  <span className="relative block">
    <select
      className={cn(controlClass, "appearance-none pe-9", className)}
      {...props}
    >
      {children}
    </select>
    <Icons.ChevronDown
      aria-hidden
      className="text-muted-foreground pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2"
    />
  </span>
);
