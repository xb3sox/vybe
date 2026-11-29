import { cn } from "@workspace/ui";

/**
 * Plain responsive table: scrolls sideways inside its card at phone width, and the first
 * column stays pinned (`start-0` flips in RTL) so a row is always identifiable.
 */
export const DataTable = ({
  caption,
  className,
  children,
}: {
  readonly caption: string;
  readonly className?: string;
  readonly children: React.ReactNode;
}) => (
  <div className="bg-card overflow-x-auto rounded-xl border">
    <table className={cn("w-full min-w-[40rem] text-start", className)}>
      <caption className="sr-only">{caption}</caption>
      {children}
    </table>
  </div>
);

export const Th = ({
  sticky,
  className,
  ...props
}: React.ComponentProps<"th"> & { readonly sticky?: boolean }) => (
  <th
    scope="col"
    className={cn(
      "type-caption text-muted-foreground border-b px-4 py-3 text-start font-medium whitespace-nowrap",
      sticky && "bg-card sticky start-0 z-10",
      className,
    )}
    {...props}
  />
);

export const Td = ({
  sticky,
  className,
  ...props
}: React.ComponentProps<"td"> & { readonly sticky?: boolean }) => (
  <td
    className={cn(
      "type-small px-4 py-3 align-middle",
      sticky && "bg-card sticky start-0 z-10",
      className,
    )}
    {...props}
  />
);

export const Tr = ({ className, ...props }: React.ComponentProps<"tr">) => (
  <tr className={cn("[&:not(:last-child)>*]:border-b", className)} {...props} />
);
