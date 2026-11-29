import * as z from "zod";

/** Client-safe contract of the messages API: schemas, limits, shapes. No database code. */

export const MESSAGE_MAX = 2000;
/** Sends allowed per sender in any rolling minute (counted in the database). */
export const MESSAGES_PER_MINUTE = 30;
export const MESSAGES_PAGE = 30;
export const MESSAGES_PAGE_MAX = 50;
export const THREADS_PAGE = 30;
export const PREVIEW_MAX = 140;
export const REPORT_NOTE_MAX = 500;
export const REPORTS_PER_DAY = 10;

/** Control characters (except tab and newline) and bidi override marks that can spoof text. */
const UNSAFE_CHARS =
  // oxlint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F‪-‮]/g;

/** Plain text only: normalised line breaks, no control or bidi-override characters, trimmed. */
export const cleanText = (value: string) =>
  value.replace(/\r\n?/g, "\n").replace(UNSAFE_CHARS, "").trim();

const id = z.string().min(1).max(64);

export const startThreadSchema = z
  .object({
    /** Guest writes to the host of this listing. */
    experienceId: id.optional(),
    /** Guest or host writes about this booking. */
    bookingId: id.optional(),
  })
  .refine(
    (v) => (v.experienceId === undefined) !== (v.bookingId === undefined),
  );
export type StartThreadInput = z.infer<typeof startThreadSchema>;

export const sendMessageSchema = z.object({
  body: z
    .string()
    .max(MESSAGE_MAX * 2)
    .transform(cleanText)
    .pipe(z.string().min(1).max(MESSAGE_MAX)),
  /** Client-generated key: a retry of the same send never creates a second message. */
  clientId: z.string().min(8).max(64),
});
export type SendMessageInput = z.infer<typeof sendMessageSchema>;

export const listMessagesQuerySchema = z.object({
  /** Older than this message id (scroll up). */
  before: id.optional(),
  /** Newer than this message id (polling). */
  since: id.optional(),
  limit: z.coerce.number().int().min(1).max(MESSAGES_PAGE_MAX).optional(),
});
export type ListMessagesQuery = z.infer<typeof listMessagesQuerySchema>;

export const MessageReportReason = {
  SPAM: "SPAM",
  HARASSMENT: "HARASSMENT",
  UNSAFE: "UNSAFE",
  INAPPROPRIATE: "INAPPROPRIATE",
  OTHER: "OTHER",
} as const;
export type MessageReportReason =
  (typeof MessageReportReason)[keyof typeof MessageReportReason];

export const reportMessageSchema = z.object({
  reason: z.enum(Object.values(MessageReportReason) as [MessageReportReason]),
  note: z
    .string()
    .max(REPORT_NOTE_MAX * 2)
    .transform(cleanText)
    .pipe(z.string().max(REPORT_NOTE_MAX))
    .optional(),
});
export type ReportMessageInput = z.infer<typeof reportMessageSchema>;

export const listThreadsQuerySchema = z.object({
  /** Older than this thread (by last activity): the next page of the inbox. */
  before: id.optional(),
});

export const markReadSchema = z.object({
  /** The newest message from the other person that the reader has on screen. */
  upTo: id,
});
