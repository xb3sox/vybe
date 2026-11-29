"use server";

import { headers } from "next/headers";

import { consumeContactAllowance } from "@workspace/api/lib/contact";
import { getClientIp } from "@workspace/auth/client-ip";
import { EmailTemplate } from "@workspace/email";
import { sendEmail } from "@workspace/email/server";
import { logger } from "@workspace/shared/logger";

import { appConfig } from "~/config/app";
import { getSession } from "~/lib/auth/server";
import { getTranslation } from "~/lib/i18n";

import env from "../../../../env.config";
import { ContactError, contactSchema, HONEYPOT_FIELD } from "./schema";

import type { ContactState } from "./schema";

const text = (form: FormData, name: string) => {
  const value = form.get(name);

  return typeof value === "string" ? value : "";
};

/**
 * Sends the contact form to the support inbox with the kit's contact template.
 * Order matters: bots are dropped first (no email, no allowance used), then the
 * input is checked, then one message is taken from the sender's hourly allowance.
 */
export const sendContactMessage = async (
  _previous: ContactState,
  form: FormData,
): Promise<ContactState> => {
  /* A filled honeypot gets the same answer as a real message, so a bot learns nothing. */
  if (text(form, HONEYPOT_FIELD)) return { status: "success" };

  const values = {
    name: text(form, "name"),
    email: text(form, "email"),
    topic: text(form, "topic"),
    message: text(form, "message"),
  };
  const fail = (error: ContactError): ContactState => ({
    status: "error",
    error,
    values,
  });

  const parsed = contactSchema.safeParse(values);
  if (!parsed.success) return fail(ContactError.INVALID);

  try {
    /* Only the TRUST_PROXY header counts: a sent X-Forwarded-For buys no fresh allowance. */
    const [session, ip] = await Promise.all([
      getSession(),
      headers().then(getClientIp),
    ]);
    const isAllowed = await consumeContactAllowance({
      userId: session?.user.id,
      ip,
    });
    if (!isAllowed) return fail(ContactError.RATE);

    /* The inbox is read by the team: the topic is written in the default language. */
    const { t } = await getTranslation({
      ns: "pages",
      locale: appConfig.locale,
    });
    const topic = t(`contact.form.topics.${parsed.data.topic}`);

    await sendEmail({
      to: env.SUPPORT_EMAIL ?? env.CONTACT_EMAIL,
      template: EmailTemplate.CONTACT_FORM,
      variables: {
        name: parsed.data.name,
        email: parsed.data.email,
        message: `[${topic}] ${parsed.data.message}`,
      },
    });

    return { status: "success" };
  } catch (error) {
    logger.error(error);

    return fail(ContactError.GENERAL);
  }
};
