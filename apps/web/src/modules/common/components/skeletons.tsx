import { cn } from "@workspace/ui";
import { Skeleton } from "@workspace/ui-web/skeleton";

/*
 * Loading shapes that match the real primitives, so nothing jumps when data lands.
 * Wrap a group in `<SkeletonGroup label={ui.loading}>` so screen readers hear one "Loading".
 */

const range = (count: number) => Array.from({ length: count }, (_, i) => i);

export const SkeletonGroup = ({
  label,
  className,
  ...props
}: React.ComponentProps<"div"> & { readonly label: string }) => (
  <div
    role="status"
    aria-busy
    aria-label={label}
    className={cn("contents", className)}
    {...props}
  />
);

export const TextSkeleton = ({
  lines = 3,
  className,
}: {
  readonly lines?: number;
  readonly className?: string;
}) => (
  <div aria-hidden className={cn("flex flex-col gap-2.5", className)}>
    {range(lines).map((i) => (
      <Skeleton
        key={i}
        className={cn("h-4", i === lines - 1 && lines > 1 ? "w-3/5" : "w-full")}
      />
    ))}
  </div>
);

export const ExperienceCardSkeleton = ({
  className,
}: {
  readonly className?: string;
}) => (
  <div aria-hidden className={cn("flex flex-col gap-3", className)}>
    <Skeleton className="aspect-4/3 w-full rounded-xl" />
    <div className="flex flex-col gap-2.5 pt-0.5">
      <div className="flex items-center justify-between gap-3">
        <Skeleton className="h-5 w-3/5" />
        <Skeleton className="h-4 w-12" />
      </div>
      <Skeleton className="h-4 w-1/4" />
      <Skeleton className="h-5 w-2/5" />
    </div>
  </div>
);

export const ExperienceGridSkeleton = ({
  count = 8,
  className,
}: {
  readonly count?: number;
  readonly className?: string;
}) => (
  <div
    aria-hidden
    className={cn(
      "grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4",
      className,
    )}
  >
    {range(count).map((i) => (
      <ExperienceCardSkeleton key={i} />
    ))}
  </div>
);

export const StatCardSkeleton = ({
  className,
}: {
  readonly className?: string;
}) => (
  <div
    aria-hidden
    className={cn(
      "bg-card flex flex-col gap-3 rounded-xl border p-5",
      className,
    )}
  >
    <Skeleton className="h-4 w-2/5" />
    <Skeleton className="h-7 w-1/2" />
    <Skeleton className="h-3.5 w-3/5" />
  </div>
);

/** A row with a thumbnail, two lines and a trailing value (trips, bookings, messages). */
export const ListRowSkeleton = ({
  className,
}: {
  readonly className?: string;
}) => (
  <div aria-hidden className={cn("flex items-center gap-4 py-3", className)}>
    <Skeleton className="size-14 shrink-0 rounded-lg" />
    <div className="flex min-w-0 flex-1 flex-col gap-2">
      <Skeleton className="h-4 w-1/2" />
      <Skeleton className="h-3.5 w-1/3" />
    </div>
    <Skeleton className="h-6 w-20 rounded-full" />
  </div>
);

export const PageHeaderSkeleton = ({
  className,
}: {
  readonly className?: string;
}) => (
  <div aria-hidden className={cn("flex flex-col gap-3", className)}>
    <Skeleton className="h-9 w-56 max-w-full" />
    <Skeleton className="h-5 w-80 max-w-full" />
  </div>
);
