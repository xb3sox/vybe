import { Skeleton } from "@workspace/ui-web/skeleton";

import { PageContainer } from "~/modules/common/components/headings";
import { SkeletonGroup } from "~/modules/common/components/skeletons";
import { getUi } from "~/modules/common/components/ui.server";
import { PostSkeleton } from "~/modules/communities/components/skeletons";

/** Same frame as the community page: cover, title, tabs, then posts. */
export default async function CommunityLoading() {
  const ui = await getUi();

  return (
    <PageContainer className="gap-6 md:gap-8">
      <SkeletonGroup label={ui.loading}>
        <Skeleton className="aspect-21/9 max-h-64 w-full rounded-2xl sm:aspect-3/1" />
        <div className="flex flex-col gap-3">
          <Skeleton className="h-10 w-2/3" />
          <Skeleton className="h-4 w-40" />
        </div>
        <Skeleton className="h-12 w-full max-w-md" />
        <div className="flex max-w-2xl flex-col gap-4">
          <PostSkeleton />
          <PostSkeleton />
        </div>
      </SkeletonGroup>
    </PageContainer>
  );
}
