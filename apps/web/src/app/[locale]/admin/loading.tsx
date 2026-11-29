import {
  ListRowSkeleton,
  PageHeaderSkeleton,
  SkeletonGroup,
} from "~/modules/common/components/skeletons";
import { getUi } from "~/modules/common/components/ui.server";

/** Shown while an admin page loads its queue: same shape as the page, so nothing jumps. */
export default async function AdminLoading() {
  const ui = await getUi();

  return (
    <SkeletonGroup label={ui.loading} className="flex w-full flex-col gap-8">
      <PageHeaderSkeleton />
      <div className="flex flex-col gap-3">
        {Array.from({ length: 5 }, (_, index) => (
          <ListRowSkeleton key={index} />
        ))}
      </div>
    </SkeletonGroup>
  );
}
