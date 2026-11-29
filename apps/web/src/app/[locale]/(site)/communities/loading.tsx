import { PageContainer } from "~/modules/common/components/headings";
import {
  PageHeaderSkeleton,
  SkeletonGroup,
} from "~/modules/common/components/skeletons";
import { getUi } from "~/modules/common/components/ui.server";
import { CommunityCardSkeleton } from "~/modules/communities/components/skeletons";

/** Same frame as the browse page, so nothing jumps when the data lands. */
export default async function CommunitiesLoading() {
  const ui = await getUi();

  return (
    <PageContainer className="gap-8 md:gap-10">
      <SkeletonGroup label={ui.loading}>
        <PageHeaderSkeleton />
        <div className="grid grid-cols-1 gap-x-6 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <CommunityCardSkeleton key={i} />
          ))}
        </div>
      </SkeletonGroup>
    </PageContainer>
  );
}
