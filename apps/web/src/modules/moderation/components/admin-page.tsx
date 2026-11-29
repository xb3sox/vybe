import {
  PageContainer,
  PageHeader,
} from "~/modules/common/components/headings";

interface AdminPageProps {
  readonly title: string;
  readonly description?: string;
  readonly before?: React.ReactNode;
  readonly actions?: React.ReactNode;
  readonly children: React.ReactNode;
}

/** Page frame for every admin screen: one h1, no double padding inside the dashboard inset. */
export const AdminPage = ({
  title,
  description,
  before,
  actions,
  children,
}: AdminPageProps) => (
  <PageContainer className="max-w-none gap-8 px-0 py-0 sm:px-0 md:gap-8 md:py-0 lg:px-0">
    <PageHeader
      title={title}
      description={description}
      before={before}
      actions={actions}
    />
    {children}
  </PageContainer>
);
