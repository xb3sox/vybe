"use client";

import { useState } from "react";

import { useTranslation } from "@workspace/i18n";
import { Button } from "@workspace/ui-web/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@workspace/ui-web/dialog";
import { Label } from "@workspace/ui-web/label";
import { Spinner } from "@workspace/ui-web/spinner";
import { Textarea } from "@workspace/ui-web/textarea";

import { useAction } from "../lib/use-action";

import type { buttonVariants } from "@workspace/ui-web/button";
import type { VariantProps } from "class-variance-authority";

/** Reasons are stored in the audit trail: at least a short sentence. */
export const MIN_REASON = 3;

interface ActionDialogProps {
  /** Omit it to open the dialog from your own control (`open` + `onOpenChange`). */
  readonly triggerLabel?: string;
  readonly open?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
  /** Shortest reason accepted (match the API schema). */
  readonly minReason?: number;
  readonly triggerVariant?: VariantProps<typeof buttonVariants>["variant"];
  readonly triggerSize?: VariantProps<typeof buttonVariants>["size"];
  readonly triggerIcon?: React.ReactNode;
  readonly title: string;
  readonly description?: string;
  readonly confirmLabel: string;
  readonly destructive?: boolean;
  /** Shows a required reason box (destructive decisions need one). */
  readonly requireReason?: boolean;
  /** Extra validity from the dialog's own fields (children). */
  readonly valid?: boolean;
  readonly successMessage: string;
  readonly onConfirm: (reason: string) => Promise<unknown>;
  readonly children?: React.ReactNode;
}

/**
 * Confirm dialog for every admin decision. Destructive ones carry a reason that goes to the
 * audit trail; the confirm button stays off until it is filled in.
 */
export const ActionDialog = ({
  triggerLabel,
  open: controlledOpen,
  onOpenChange,
  minReason = MIN_REASON,
  triggerVariant = "outline",
  triggerSize = "sm",
  triggerIcon,
  title,
  description,
  confirmLabel,
  destructive = false,
  requireReason = false,
  valid = true,
  successMessage,
  onConfirm,
  children,
}: ActionDialogProps) => {
  const { t } = useTranslation("moderation");
  const { run, isPending } = useAction();
  const [ownOpen, setOwnOpen] = useState(false);
  const [reason, setReason] = useState("");

  const open = controlledOpen ?? ownOpen;
  const setOpen = (next: boolean) => {
    setOwnOpen(next);
    onOpenChange?.(next);
  };

  const reasonOk = !requireReason || reason.trim().length >= minReason;

  const submit = async () => {
    const done = await run(() => onConfirm(reason.trim()), successMessage);

    if (done) {
      setOpen(false);
      setReason("");
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {triggerLabel && (
        <DialogTrigger
          render={
            <Button
              variant={triggerVariant}
              size={triggerSize}
              className="min-h-11 sm:min-h-0"
            />
          }
        >
          {triggerIcon}
          {triggerLabel}
        </DialogTrigger>
      )}
      <DialogContent showCloseButton={false} className="max-h-[90dvh]">
        <DialogHeader className="text-start">
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>

        {children}

        {requireReason && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="action-reason">{t("common.reason")}</Label>
            <Textarea
              id="action-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={500}
              rows={3}
              placeholder={t("common.reasonPlaceholder")}
              aria-describedby="action-reason-hint"
            />
            <p
              id="action-reason-hint"
              className="type-caption text-muted-foreground"
            >
              {t("common.reasonHint")}
            </p>
          </div>
        )}

        <DialogFooter>
          <Button
            variant="outline"
            className="min-h-11 sm:min-h-0"
            onClick={() => setOpen(false)}
            disabled={isPending}
          >
            {t("common.cancel")}
          </Button>
          <Button
            variant={destructive ? "destructive" : "default"}
            className="min-h-11 sm:min-h-0"
            onClick={() => void submit()}
            disabled={isPending || !reasonOk || !valid}
          >
            {isPending && <Spinner />}
            {isPending ? t("common.working") : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
