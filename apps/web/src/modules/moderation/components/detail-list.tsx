import { cn } from "@workspace/ui";

export interface DetailItem {
  readonly label: string;
  readonly value: React.ReactNode;
}

/** Label / value pairs in a responsive grid. Empty values show a dash, never a blank. */
export const DetailList = ({
  items,
  className,
}: {
  readonly items: readonly DetailItem[];
  readonly className?: string;
}) => (
  <dl
    className={cn(
      "grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3",
      className,
    )}
  >
    {items.map((item) => (
      <div key={item.label} className="flex min-w-0 flex-col gap-1">
        <dt className="type-caption text-muted-foreground">{item.label}</dt>
        <dd className="type-small text-foreground wrap-anywhere">
          {item.value || "—"}
        </dd>
      </div>
    ))}
  </dl>
);

/** A bordered block with a title: the unit of every detail page. */
export const Panel = ({
  title,
  description,
  children,
  className,
}: {
  readonly title: string;
  readonly description?: string;
  readonly children: React.ReactNode;
  readonly className?: string;
}) => (
  <section
    className={cn(
      "bg-card flex flex-col gap-4 rounded-xl border p-5",
      className,
    )}
  >
    <div className="flex flex-col gap-1">
      <h2 className="type-title text-foreground">{title}</h2>
      {description && (
        <p className="type-small text-muted-foreground">{description}</p>
      )}
    </div>
    {children}
  </section>
);
