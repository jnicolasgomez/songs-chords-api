import crypto from "node:crypto";
import logger from "../utils/logger.ts";
import type {
  EmailBatchItemResult,
  EmailMessage,
  EmailProvider,
  EmailSendResult,
} from "./types.ts";

export const DEFAULT_FROM =
  process.env.EMAIL_FROM || "Bandmate <hello@bandmatemusic.com>";
export const DEFAULT_REPLY_TO =
  process.env.EMAIL_REPLY_TO || "bandmatemusicapp@gmail.com";

export class ConsoleProvider implements EmailProvider {
  readonly name = "console";
  readonly sent: EmailMessage[] = [];

  async send(msg: EmailMessage): Promise<EmailSendResult> {
    const id = `console-${crypto.randomUUID()}`;
    this.sent.push(msg);
    logger.info("Email sent via ConsoleProvider", {
      id,
      to: msg.to,
      subject: msg.subject,
      from: msg.from || DEFAULT_FROM,
      textPreview: msg.text.slice(0, 160),
    });
    return { id };
  }

  async sendBatch(msgs: EmailMessage[]): Promise<EmailBatchItemResult[]> {
    const results: EmailBatchItemResult[] = [];
    for (const msg of msgs) {
      const res = await this.send(msg);
      results.push({ id: res.id });
    }
    return results;
  }
}

export interface ResendProviderOptions {
  apiKey: string;
  defaultFrom?: string;
  defaultReplyTo?: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

export class ResendProvider implements EmailProvider {
  readonly name = "resend";
  private readonly apiKey: string;
  private readonly defaultFrom: string;
  private readonly defaultReplyTo: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: ResendProviderOptions) {
    if (!options.apiKey) {
      throw new Error("ResendProvider requires an apiKey");
    }
    this.apiKey = options.apiKey;
    this.defaultFrom = options.defaultFrom || DEFAULT_FROM;
    this.defaultReplyTo = options.defaultReplyTo || DEFAULT_REPLY_TO;
    this.baseUrl = (options.baseUrl || "https://api.resend.com").replace(/\/$/, "");
    this.fetchImpl = options.fetchImpl || globalThis.fetch;
  }

  private toResendPayload(msg: EmailMessage) {
    return {
      from: msg.from || this.defaultFrom,
      to: [msg.to],
      reply_to: msg.replyTo || this.defaultReplyTo,
      subject: msg.subject,
      html: msg.html,
      text: msg.text,
      ...(msg.headers ? { headers: msg.headers } : {}),
      ...(msg.tags && msg.tags.length > 0 ? { tags: msg.tags } : {}),
    };
  }

  private async postJson(path: string, body: unknown): Promise<Response> {
    const url = `${this.baseUrl}${path}`;
    const headers = {
      Authorization: `Bearer ${this.apiKey}`,
      "Content-Type": "application/json",
    };
    const payload = JSON.stringify(body);
    let res = await this.fetchImpl(url, { method: "POST", headers, body: payload });
    if (res.status === 429) {
      const retryAfterSec = Number(res.headers.get("retry-after"));
      const waitMs =
        Number.isFinite(retryAfterSec) && retryAfterSec > 0
          ? Math.min(retryAfterSec * 1000, 5000)
          : 1000;
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      res = await this.fetchImpl(url, { method: "POST", headers, body: payload });
    }
    return res;
  }

  async send(msg: EmailMessage): Promise<EmailSendResult> {
    const res = await this.postJson("/emails", this.toResendPayload(msg));
    const raw = await res.text();
    if (!res.ok) {
      throw new Error(`Resend send failed (${res.status}): ${raw}`);
    }
    const parsed = raw ? (JSON.parse(raw) as { id?: string }) : {};
    if (!parsed.id) {
      throw new Error("Resend send response missing message id");
    }
    return { id: parsed.id };
  }

  async sendBatch(msgs: EmailMessage[]): Promise<EmailBatchItemResult[]> {
    if (msgs.length === 0) return [];
    if (msgs.length > 100) {
      throw new Error("Resend batch supports at most 100 messages per call");
    }
    const res = await this.postJson(
      "/emails/batch",
      msgs.map((m) => this.toResendPayload(m)),
    );
    const raw = await res.text();
    if (!res.ok) {
      const errorMsg = `Resend batch failed (${res.status}): ${raw}`;
      return msgs.map(() => ({ error: errorMsg }));
    }
    const parsed = raw ? JSON.parse(raw) : {};
    const items: Array<{ id?: string; error?: string }> = Array.isArray(parsed?.data)
      ? parsed.data
      : Array.isArray(parsed)
        ? parsed
        : [];
    return msgs.map((_, idx) => {
      const item = items[idx];
      if (item?.id) return { id: item.id };
      return { error: item?.error || "Missing batch item id from Resend" };
    });
  }
}

export function createDefaultProvider(): EmailProvider {
  const mode = (process.env.EMAIL_PROVIDER || "").toLowerCase();
  const apiKey = process.env.RESEND_API_KEY;

  if (mode === "console") {
    return new ConsoleProvider();
  }
  if (mode === "resend" || apiKey) {
    if (!apiKey) {
      throw new Error("EMAIL_PROVIDER=resend requires RESEND_API_KEY");
    }
    return new ResendProvider({ apiKey });
  }
  if (process.env.NODE_ENV === "production") {
    logger.warn(
      "RESEND_API_KEY is not configured in production; falling back to ConsoleProvider",
    );
  }
  return new ConsoleProvider();
}
