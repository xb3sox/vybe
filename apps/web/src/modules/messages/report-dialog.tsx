"use client";

import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import {
  MessageReportReason,
  REPORT_NOTE_MAX,
} from "@workspace/api/lib/messages";
import { useTranslation } from "@workspace/i18n";
import { Button } from "@workspace/ui-web/button";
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
} from "@workspace/ui-web/modal";
import { RadioGroup, RadioGroupItem } from "@workspace/ui-web/radio-group";
import { Spinner } from "@workspace/ui-web/spinner";
import { Textarea } from "@workspace/ui-web/textarea";
import { toast } from "@workspace/ui-web/toast";

import { reportMessage } from "./lib/client";

const REASONS = Object.values(MessageReportReason);

/** Report one message to the moderators. The other person is never told. */
export const ReportDialog = ({
  messageId,
  onClose,
}: {
  /** The message being reported; `null` keeps the dialog closed. */
  messageId: string | null;
  onClose: () => void;
}) => {
  const { t } = useTranslation("messages");
  const [reason, setReason] = useState<MessageReportReason>(
    MessageReportReason.SPAM,
  );
  const [note, setNote] = useState("");

  const report = useMutation({
    mutationFn: () =>
      reportMessage(messageId ?? "", {
        reason,
        note: note.trim() || undefined,
      }),
    onSuccess: () => {
      toast.add({ type: "success", title: t("report.done") });
      setNote("");
      onClose();
    },
  });

  const handleOpenChange = (open: boolean) => {
    if (!open) onClose();
  };

  return (
    <Modal
      open={messageId !== null}
      dialog={{ onOpenChange: handleOpenChange }}
      drawer={{ onOpenChange: handleOpenChange }}
    >
      <ModalContent>
        <ModalHeader>
          <ModalTitle>{t("report.title")}</ModalTitle>
          <ModalDescription>{t("report.description")}</ModalDescription>
        </ModalHeader>
        <ModalBody className="flex flex-col gap-4">
          <fieldset className="flex flex-col gap-2">
            <legend className="type-small text-foreground mb-1 font-medium">
              {t("report.reason")}
            </legend>
            <RadioGroup
              value={reason}
              onValueChange={(value) => setReason(value as MessageReportReason)}
            >
              {REASONS.map((item) => (
                <Label
                  key={item}
                  htmlFor={`report-${item}`}
                  className="type-body flex min-h-11 items-center gap-3"
                >
                  <RadioGroupItem id={`report-${item}`} value={item} />
                  {t(`report.reasons.${item}`)}
                </Label>
              ))}
            </RadioGroup>
          </fieldset>
          <div className="flex flex-col gap-2">
            <Label htmlFor="report-note">{t("report.note")}</Label>
            <Textarea
              id="report-note"
              dir="auto"
              rows={3}
              value={note}
              maxLength={REPORT_NOTE_MAX}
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
            onClick={() => report.mutate()}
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
