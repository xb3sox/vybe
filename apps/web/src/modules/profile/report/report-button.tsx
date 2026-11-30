"use client";

import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";

import { cn } from "@workspace/ui";

import { pathsConfig } from "~/config/paths";
import { useSignedInHint } from "~/modules/common/viewer";

import { reportTriggerClass, ReportTriggerContent } from "./report-trigger";

import type { ReportTargetType } from "@workspace/shared/constants";

export interface ReportButtonProps {
  readonly targetType: ReportTargetType;
  readonly targetId: string;
  /** Round icon-only button (next to share / save). Default is a quiet text button. */
  readonly iconOnly?: boolean;
  readonly className?: string;
}

/* The dialog, the auth client and the API client load only for members. */
const MemberReportButton = dynamic(() =>
  import("./member-report-button").then((mod) => mod.MemberReportButton),
);

/**
 * "Report" for a listing, review, profile, post or community. Opens a short form
 * (reason + optional note); signed-out visitors are sent to sign in and back.
 */
export const ReportButton = (props: ReportButtonProps) => {
  const signedIn = useSignedInHint();
  const router = useRouter();
  const pathname = usePathname();
  const iconOnly = props.iconOnly ?? false;

  if (signedIn !== false) return <MemberReportButton {...props} />;

  return (
    <button
      type="button"
      className={cn(reportTriggerClass(iconOnly), props.className)}
      onClick={() =>
        router.push(
          `${pathsConfig.auth.login}?redirectTo=${encodeURIComponent(pathname)}`,
        )
      }
    >
      <ReportTriggerContent iconOnly={iconOnly} />
    </button>
  );
};
