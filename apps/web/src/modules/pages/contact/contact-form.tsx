"use client";

import { useActionState, useEffect, useRef, useState } from "react";

import { useTranslation } from "@workspace/i18n";
import { cn } from "@workspace/ui";
import { Button } from "@workspace/ui-web/button";
import { Icons } from "@workspace/ui-web/icons";

import {
  controlClass,
  FieldLabel,
  NativeSelect,
} from "~/modules/experiences/components/fields";

import { sendContactMessage } from "./actions";
import {
  CONTACT_TOPICS,
  HONEYPOT_FIELD,
  INITIAL_CONTACT_STATE,
  MAX_EMAIL_LENGTH,
  MAX_MESSAGE_LENGTH,
  MAX_NAME_LENGTH,
  MIN_MESSAGE_LENGTH,
} from "./schema";

interface ContactFormProps {
  /** Signed-in visitors get their own details filled in. */
  readonly defaults?: { readonly name: string; readonly email: string };
}

/** Remounts the form for "send another message", which also clears the action state. */
export const ContactForm = ({ defaults }: ContactFormProps) => {
  const [round, setRound] = useState(0);

  return (
    <Fields
      key={round}
      defaults={defaults}
      onAgain={() => setRound((value) => value + 1)}
    />
  );
};

const Fields = ({
  defaults,
  onAgain,
}: ContactFormProps & { readonly onAgain: () => void }) => {
  const { t } = useTranslation("pages");
  const [state, action, isPending] = useActionState(
    sendContactMessage,
    INITIAL_CONTACT_STATE,
  );
  const outcome = useRef<HTMLDivElement>(null);

  /* Move focus to the result so keyboard and screen-reader users hear it at once. */
  useEffect(() => {
    if (state.status !== "idle") outcome.current?.focus();
  }, [state]);

  if (state.status === "success") {
    return (
      <div
        ref={outcome}
        tabIndex={-1}
        role="status"
        className="bg-card flex flex-col items-start gap-4 rounded-xl border p-6 outline-none sm:p-8"
      >
        <span className="bg-accent text-accent-foreground grid size-12 place-items-center rounded-full">
          <Icons.Check aria-hidden className="size-6" />
        </span>
        <div className="flex flex-col gap-1">
          <h2 className="type-h3 text-foreground">
            {t("contact.form.success.title")}
          </h2>
          <p className="type-body text-muted-foreground">
            {t("contact.form.success.body")}
          </p>
        </div>
        <Button variant="outline" size="lg" onClick={onAgain}>
          {t("contact.form.success.again")}
        </Button>
      </div>
    );
  }

  const values = state.values;

  return (
    <form
      action={action}
      aria-label={t("contact.form.label")}
      className="bg-card flex flex-col gap-5 rounded-xl border p-5 sm:p-8"
    >
      {state.status === "error" && state.error && (
        <div
          ref={outcome}
          tabIndex={-1}
          role="alert"
          className="border-destructive text-foreground flex gap-3 rounded-lg border p-4 outline-none"
        >
          <Icons.TriangleAlert
            aria-hidden
            className="text-destructive mt-0.5 size-5 shrink-0"
          />
          <p className="type-body">{t(`contact.form.error.${state.error}`)}</p>
        </div>
      )}

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor="contact-name">
            {t("contact.form.name")}
          </FieldLabel>
          <input
            id="contact-name"
            dir="auto"
            name="name"
            autoComplete="name"
            required
            minLength={2}
            maxLength={MAX_NAME_LENGTH}
            defaultValue={values?.name ?? defaults?.name}
            className={controlClass}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor="contact-email">
            {t("contact.form.email")}
          </FieldLabel>
          <input
            id="contact-email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            spellCheck={false}
            dir="ltr"
            required
            maxLength={MAX_EMAIL_LENGTH}
            defaultValue={values?.email ?? defaults?.email}
            aria-describedby="contact-email-hint"
            className={cn(controlClass, "text-start")}
          />
          <p
            id="contact-email-hint"
            className="type-caption text-muted-foreground"
          >
            {t("contact.form.emailHint")}
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <FieldLabel htmlFor="contact-topic">
          {t("contact.form.topic")}
        </FieldLabel>
        <NativeSelect
          key={values?.topic}
          id="contact-topic"
          name="topic"
          required
          defaultValue={values?.topic ?? CONTACT_TOPICS[0]}
        >
          {CONTACT_TOPICS.map((topic) => (
            <option key={topic} value={topic}>
              {t(`contact.form.topics.${topic}`)}
            </option>
          ))}
        </NativeSelect>
      </div>

      <div className="flex flex-col gap-1.5">
        <FieldLabel htmlFor="contact-message">
          {t("contact.form.message")}
        </FieldLabel>
        <textarea
          id="contact-message"
          dir="auto"
          name="message"
          required
          rows={6}
          minLength={MIN_MESSAGE_LENGTH}
          maxLength={MAX_MESSAGE_LENGTH}
          defaultValue={values?.message}
          aria-describedby="contact-message-hint"
          className={cn(controlClass, "h-auto min-h-36 resize-y py-2.5")}
        />
        <p
          id="contact-message-hint"
          className="type-caption text-muted-foreground"
        >
          {t("contact.form.messageHint")}
        </p>
      </div>

      {/* Honeypot: off-screen, out of the tab order and hidden from assistive tech. */}
      <div aria-hidden className="sr-only">
        <label htmlFor="contact-website">{t("contact.form.website")}</label>
        <input
          id="contact-website"
          name={HONEYPOT_FIELD}
          type="text"
          tabIndex={-1}
          autoComplete="off"
        />
      </div>

      <Button
        type="submit"
        size="lg"
        disabled={isPending}
        aria-busy={isPending}
        className="h-12 w-full rounded-lg text-base sm:w-fit sm:px-8"
      >
        {isPending ? t("contact.form.sending") : t("contact.form.submit")}
      </Button>
    </form>
  );
};
