/**
 * Client-safe contract of the messages API (schemas, limits, pure helpers).
 * Import as `@workspace/api/lib/messages`. No database code in here.
 */
export * from "../modules/messages/schema";

export type { MessageDto } from "../modules/messages/send";
