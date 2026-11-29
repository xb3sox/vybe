import { PageContainer } from "~/modules/common/components/headings";
import {
  ExperienceGridSkeleton,
  PageHeaderSkeleton,
  SkeletonGroup,
  TextSkeleton,
} from "~/modules/common/components/skeletons";
import { getUi } from "~/modules/common/components/ui.server";

/** Same frame as the results page, so nothing jumps when the data lands. */
export default async function ExperiencesLoading() {
  const ui = await getUi();

  return (
    <PageContainer className="gap-8 md:gap-10">
      <SkeletonGroup label={ui.loading}>
        <PageHeaderSkeleton />
        <div className="grid grid-cols-1 gap-x-10 gap-y-6 lg:grid-cols-[17.5rem_minmax(0,1fr)]">
          <div className="hidden flex-col gap-8 lg:flex">
            <TextSkeleton lines={4} />
            <TextSkeleton lines={4} />
            <TextSkeleton lines={3} />
          </div>
          <ExperienceGridSkeleton count={6} className="xl:grid-cols-3" />
        </div>
      </SkeletonGroup>
    </PageContainer>
  );
}
