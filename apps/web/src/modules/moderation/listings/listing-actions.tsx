"use client";

import { useTranslation } from "@workspace/i18n";
import { ExperienceStatus } from "@workspace/shared/constants";
import { Icons } from "@workspace/ui-web/icons";

import { ActionDialog } from "../components/action-dialog";
import { listingActions } from "../lib/mutations";

interface ListingActionsProps {
  readonly id: string;
  /** The version the admin is looking at: a stale one means someone else decided first. */
  readonly version: number;
  readonly status: ExperienceStatus;
  readonly suspendedByAdmin: boolean;
  readonly featured: boolean;
  readonly title: string;
}

export const ListingActions = ({
  id,
  version,
  status,
  suspendedByAdmin,
  featured,
  title,
}: ListingActionsProps) => {
  const { t } = useTranslation("moderation");
  const canRestore =
    status === ExperienceStatus.REJECTED ||
    (status === ExperienceStatus.PAUSED && suspendedByAdmin);
  /* Only a live listing can be featured; unfeaturing always works. */
  const canFeature =
    !featured && status === ExperienceStatus.APPROVED && !suspendedByAdmin;

  if (
    status !== ExperienceStatus.PENDING &&
    status !== ExperienceStatus.APPROVED &&
    !canRestore &&
    !featured
  ) {
    return (
      <p className="type-small text-muted-foreground">
        {t("listings.actions.none")}
      </p>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      {status === ExperienceStatus.PENDING && (
        <>
          <ActionDialog
            triggerLabel={t("listings.actions.approve")}
            triggerVariant="default"
            triggerIcon={<Icons.Check />}
            title={t("listings.dialogs.approve.title")}
            description={t("listings.dialogs.approve.description", { title })}
            confirmLabel={t("listings.actions.approve")}
            successMessage={t("listings.toast.approved")}
            onConfirm={() => listingActions.approve(id, version)}
          />
          <ActionDialog
            triggerLabel={t("listings.actions.reject")}
            triggerIcon={<Icons.XCircle />}
            title={t("listings.dialogs.reject.title")}
            description={t("listings.dialogs.reject.description", { title })}
            confirmLabel={t("listings.actions.reject")}
            destructive
            requireReason
            successMessage={t("listings.toast.rejected")}
            onConfirm={(reason) => listingActions.reject(id, version, reason)}
          />
        </>
      )}
      {status === ExperienceStatus.APPROVED && (
        <ActionDialog
          triggerLabel={t("listings.actions.suspend")}
          triggerIcon={<Icons.Ban />}
          title={t("listings.dialogs.suspend.title")}
          description={t("listings.dialogs.suspend.description", { title })}
          confirmLabel={t("listings.actions.suspend")}
          destructive
          requireReason
          successMessage={t("listings.toast.suspended")}
          onConfirm={(reason) => listingActions.suspend(id, version, reason)}
        />
      )}
      {canRestore && (
        <ActionDialog
          triggerLabel={t("listings.actions.restore")}
          triggerIcon={<Icons.CheckCircle2 />}
          title={t("listings.dialogs.restore.title")}
          description={t(
            status === ExperienceStatus.REJECTED
              ? "listings.dialogs.restore.descriptionRejected"
              : "listings.dialogs.restore.description",
            { title },
          )}
          confirmLabel={t("listings.actions.restore")}
          successMessage={t("listings.toast.restored")}
          onConfirm={() => listingActions.restore(id, version)}
        />
      )}
      {canFeature && (
        <ActionDialog
          triggerLabel={t("listings.actions.feature")}
          triggerIcon={<Icons.Star />}
          title={t("listings.dialogs.feature.title")}
          description={t("listings.dialogs.feature.description", { title })}
          confirmLabel={t("listings.actions.feature")}
          successMessage={t("listings.toast.featured")}
          onConfirm={() => listingActions.setFeatured(id, version, true)}
        />
      )}
      {featured && (
        <ActionDialog
          triggerLabel={t("listings.actions.unfeature")}
          triggerIcon={<Icons.Star />}
          title={t("listings.dialogs.unfeature.title")}
          description={t("listings.dialogs.unfeature.description", { title })}
          confirmLabel={t("listings.actions.unfeature")}
          successMessage={t("listings.toast.unfeatured")}
          onConfirm={() => listingActions.setFeatured(id, version, false)}
        />
      )}
    </div>
  );
};
