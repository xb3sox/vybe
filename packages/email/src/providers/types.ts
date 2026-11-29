export interface EmailProviderStrategy {
  send: (args: {
    to: string;
    subject: string;
    text: string;
    html?: string;
    /** Stable Message-ID seed: the same email retried keeps the same id (provider-side dedupe). */
    messageId?: string;
  }) => Promise<void>;
}
