import { Skeleton } from "@workspace/ui-web/skeleton";

export const CommunityCardSkeleton = () => (
  <div aria-hidden className="flex flex-col gap-3">
    <Skeleton className="aspect-16/9 w-full rounded-xl" />
    <div className="flex flex-col gap-2.5">
      <Skeleton className="h-5 w-3/5" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-1/3" />
    </div>
  </div>
);

export const PostSkeleton = () => (
  <div
    aria-hidden
    className="bg-card flex flex-col gap-3 rounded-xl border p-4"
  >
    <div className="flex items-center gap-3">
      <Skeleton className="size-10 rounded-full" />
      <div className="flex flex-col gap-2">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-3 w-20" />
      </div>
    </div>
    <Skeleton className="h-4 w-full" />
    <Skeleton className="h-4 w-4/5" />
    <Skeleton className="h-9 w-40 rounded-full" />
  </div>
);
