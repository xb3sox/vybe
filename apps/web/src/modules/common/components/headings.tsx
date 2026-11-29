import { cn } from "@workspace/ui";

interface SectionHeadingProps extends Omit<
  React.ComponentProps<"div">,
  "title"
> {
  readonly title: React.ReactNode;
  readonly description?: React.ReactNode;
  /** Sits at the end of the row ("See all" link, a filter). */
  readonly action?: React.ReactNode;
  readonly as?: "h2" | "h3";
  /** Give the heading an id to point `aria-labelledby` at. */
  readonly headingId?: string;
}

/**
 * Title of a section inside a page. Start-aligned, with an optional action at the end.
 * No label above the title: the title carries the section.
 */
export const SectionHeading = ({
  title,
  description,
  action,
  as: Heading = "h2",
  headingId,
  className,
  ...props
}: SectionHeadingProps) => (
  <div
    className={cn(
      "flex flex-wrap items-end justify-between gap-x-6 gap-y-3",
      className,
    )}
    {...props}
  >
    <div className="flex min-w-0 flex-col gap-1.5">
      <Heading
        id={headingId}
        className={cn(
          "text-foreground",
          Heading === "h2" ? "type-h2" : "type-h3",
        )}
      >
        {title}
      </Heading>
      {description && (
        <p className="type-body text-muted-foreground measure text-pretty">
          {description}
        </p>
      )}
    </div>
    {action && <div className="shrink-0">{action}</div>}
  </div>
);

interface PageHeaderProps extends Omit<
  React.ComponentProps<"header">,
  "title"
> {
  readonly title: React.ReactNode;
  readonly description?: React.ReactNode;
  /** Buttons at the end of the row (max one primary). */
  readonly actions?: React.ReactNode;
  /** Slot above the title: back link or breadcrumb. */
  readonly before?: React.ReactNode;
  /** Slot under the header: tabs or filters. */
  readonly after?: React.ReactNode;
}

/** The one `h1` of a page, with its description and page-level actions. */
export const PageHeader = ({
  title,
  description,
  actions,
  before,
  after,
  className,
  ...props
}: PageHeaderProps) => (
  <header className={cn("flex flex-col gap-5", className)} {...props}>
    {before}
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="flex min-w-0 flex-col gap-2">
        <h1 className="type-h1 text-foreground">{title}</h1>
        {description && (
          <p className="type-lead text-muted-foreground measure text-pretty">
            {description}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {actions}
        </div>
      )}
    </div>
    {after}
  </header>
);

/** Page width and rhythm: wrap a page body in this, then stack sections with `gap`. */
export const PageContainer = ({
  className,
  ...props
}: React.ComponentProps<"div">) => (
  <div
    className={cn(
      "mx-auto flex w-full max-w-[1280px] flex-col gap-10 px-4 py-8 sm:px-6 md:gap-14 md:py-12 lg:px-8",
      className,
    )}
    {...props}
  />
);
