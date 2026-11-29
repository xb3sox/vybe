"use client";

import { useMutation } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";

import { ReportReason } from "@workspace/api/lib/reports";
import { useTranslation } from "@workspace/i18n";
import { cn } from "@workspace/ui";
import { Button, buttonVariants } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";
import { Label } from "@workspace/ui-web/label";
import {
  Modal,
  ModalBody,
  ModalClose,
  ModalContent,
  ModalDescription,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTrigger,
} from "@workspace/ui-web/modal";
import { Spinner } from "@workspace/ui-web/spinner";
import { Textarea } from "@workspace/ui-web/textarea";
import { toast } from "@workspace/ui-web/toast";

import { pathsConfig } from "~/config/paths";
import { authClient } from "~/lib/auth/client";

import { profileMutations } from "../lib/api";

import type { ReportTargetType } from "@workspace/shared/constants";

interface ReportButtonProps {
  readonly targetType: ReportTargetType;
  readonly targetId: string;
  /** Round icon-only button (next to share / save). Default is a quiet text button. */
  readonly iconOnly?: boolean;
  readonly className?: string;
}

const REASONS = Object.values(ReportReason);
const NOTE_MAX = 500;

/**
 * "Report" for a listing, review, profile, post or community. Opens a short form
 * (reason + optional note); signed-out visitors are sent to sign in and back.
 */
export const ReportButton = ({
  targetType,
  targetId,
  iconOnly = false,
  className,
}: ReportButtonProps) => {
  const { t } = useTranslation("profile");
  const router = useRouter();
  const pathname = usePathname();
  const { data: session, isPending } = authClient.useSession();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason>(ReportReason.SPAM);
  const [note, setNote] = useState("");

  const report = useMutation({
    ...profileMutations.report,
    onSuccess: () => {
      toast.add({ type: "success", title: t("report.sent") });
      setOpen(false);
      setNote("");
    },
  });

  const triggerClass = iconOnly
    ? buttonVariants({
        variant: "outline",
        size: "icon-lg",
        className: "rounded-full",
      })
    : buttonVariants({
        variant: "ghost",
        size: "sm",
        className: "text-muted-foreground min-h-11 gap-1.5 px-2",
      });

  const trigger = (
    <>
      <Icons.Flag aria-hidden className="size-4" />
      {iconOnly ? <span className="sr-only">{t("report.action")}</span> : null}
      {iconOnly ? null : t("report.action")}
    </>
  );

  if (!session?.user) {
    return (
      <button
        type="button"
        className={cn(triggerClass, className)}
        onClick={() =>
          !isPending &&
          router.push(
            `${pathsConfig.auth.login}?redirectTo=${encodeURIComponent(pathname)}`,
          )
        }
      >
        {trigger}
      </button>
    );
  }

  return (
    <Modal
      open={open}
      dialog={{ onOpenChange: setOpen }}
      drawer={{ onOpenChange: setOpen }}
    >
      <ModalTrigger
        render={
          <button
            type="button"
            aria-label={t("report.action")}
            className={cn(triggerClass, className)}
          />
        }
      >
        {trigger}
      </ModalTrigger>
      <ModalContent>
        <ModalHeader>
          <ModalTitle>{t(`report.title.${targetType}`)}</ModalTitle>
          <ModalDescription>{t("report.hint")}</ModalDescription>
        </ModalHeader>
        <ModalBody className="flex flex-col gap-5">
          <fieldset className="flex flex-col gap-2">
            <legend className="type-small text-foreground mb-1 font-medium">
              {t("report.reason")}
            </legend>
            {REASONS.map((value) => (
              <label
                key={value}
                className="type-body hover:bg-accent/50 has-checked:border-primary has-checked:bg-accent flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3"
              >
                <input
                  type="radio"
                  name="report-reason"
                  value={value}
                  checked={reason === value}
                  onChange={() => setReason(value)}
                  className="accent-primary size-4"
                />
                {t(`report.reasons.${value}`)}
              </label>
            ))}
          </fieldset>
          <div className="flex flex-col gap-2">
            <Label htmlFor="report-note">{t("report.note")}</Label>
            <Textarea
              id="report-note"
              value={note}
              rows={3}
              maxLength={NOTE_MAX}
              placeholder={t("report.notePlaceholder")}
              onChange={(event) => setNote(event.target.value)}
            />
          </div>
        </ModalBody>
        <ModalFooter>
          <ModalClose render={<Button variant="ghost" className="min-h-11" />}>
            {t("report.cancel")}
          </ModalClose>
          <Button
            className="min-h-11"
            disabled={report.isPending}
            onClick={() =>
              report.mutate({
                targetType,
                targetId,
                reason,
                note: note.trim() || undefined,
              })
            }
          >
            {report.isPending ? (
              <Spinner className="size-4" />
            ) : (
              t("report.submit")
            )}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
};
