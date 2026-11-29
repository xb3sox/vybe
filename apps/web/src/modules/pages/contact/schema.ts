import * as z from "zod";

export const CONTACT_TOPICS = [
  "booking",
  "payment",
  "hosting",
  "account",
  "safety",
  "other",
] as const;
export type ContactTopic = (typeof CONTACT_TOPICS)[number];

export const MAX_NAME_LENGTH = 100;
export const MAX_EMAIL_LENGTH = 254;
export const MIN_MESSAGE_LENGTH = 10;
export const MAX_MESSAGE_LENGTH = 4000;
/** Hidden from people, tempting to bots: a filled value means the form was not typed by a person. */
export const HONEYPOT_FIELD = "website";

export const contactSchema = z.object({
  name: z.string().trim().min(2).max(MAX_NAME_LENGTH),
  email: z.email().max(MAX_EMAIL_LENGTH),
  topic: z.enum(CONTACT_TOPICS),
  message: z.string().trim().min(MIN_MESSAGE_LENGTH).max(MAX_MESSAGE_LENGTH),
});

export const ContactError = {
  INVALID: "invalid",
  RATE: "rate",
  GENERAL: "general",
} as const;
export type ContactError = (typeof ContactError)[keyof typeof ContactError];

export interface ContactState {
  readonly status: "idle" | "success" | "error";
  readonly error?: ContactError;
  /** What the person typed, handed back after an error so nothing is lost. */
  readonly values?: {
    readonly name: string;
    readonly email: string;
    readonly topic: string;
    readonly message: string;
  };
}

export const INITIAL_CONTACT_STATE: ContactState = { status: "idle" };
