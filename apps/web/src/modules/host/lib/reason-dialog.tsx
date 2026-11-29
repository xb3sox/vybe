"use client";

import { useState } from "react";

import { Button } from "@workspace/ui-web/button";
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

import { Field, TextArea } from "./fields";

export const MIN_REASON_LENGTH = 5;

interface ReasonDialogProps {
  readonly id: string;
  readonly trigger: string;
  readonly title: string;
  readonly description: React.ReactNode;
  readonly reasonLabel: string;
  readonly reasonHint: string;
  readonly confirm: string;
  readonly keep: string;
  readonly isPending: boolean;
  /** Resolves when the action is done; the dialog then closes. */
  readonly onConfirm: (reason: string) => Promise<unknown>;
  readonly triggerClassName?: string;
}

/** A destructive action that needs a confirmation AND a written reason. */
export const ReasonDialog = (props: ReasonDialogProps) => {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const isValid = reason.trim().length >= MIN_REASON_LENGTH;

  const handleConfirm = async () => {
    try {
      await props.onConfirm(reason.trim());
      setOpen(false);
      setReason("");
    } catch {
      /* The error is toasted globally; the dialog stays open to retry. */
    }
  };

  return (
    <Modal
      open={open}
      dialog={{ onOpenChange: setOpen }}
      drawer={{ onOpenChange: setOpen }}
    >
      <ModalTrigger
        render={
          <Button
            variant="ghost"
            className={props.triggerClassName ?? "text-destructive min-h-11"}
          />
        }
      >
        {props.trigger}
      </ModalTrigger>
      <ModalContent>
        <ModalHeader>
          <ModalTitle>{props.title}</ModalTitle>
          <ModalDescription>{props.description}</ModalDescription>
        </ModalHeader>
        <ModalBody>
          <Field
            id={props.id}
            label={props.reasonLabel}
            hint={props.reasonHint}
          >
            <TextArea
              id={props.id}
              value={reason}
              maxLength={500}
              rows={3}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
        </ModalBody>
        <ModalFooter>
          <ModalClose render={<Button variant="ghost" className="min-h-11" />}>
            {props.keep}
          </ModalClose>
          <Button
            variant="destructive"
            className="min-h-11"
            disabled={!isValid || props.isPending}
            onClick={handleConfirm}
          >
            {props.isPending ? <Spinner className="size-4" /> : props.confirm}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
};
