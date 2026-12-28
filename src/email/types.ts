import { z } from "zod";
import { BAND_ROLES } from "../users/types.ts";
import type { BandRole } from "../users/types.ts";

export const EMAIL_LOCALES = ["en", "es"] as const;
export type EmailLocale = (typeof EMAIL_LOCALES)[number];

export const NOTIFICATION_CATEGORIES = ["product_updates", "activity"] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const CAMPAIGN_CATEGORIES = ["product_updates", "transactional"] as const;
export type CampaignCategory = (typeof CAMPAIGN_CATEGORIES)[number];

export type EmailSuppressionReason = "bounced" | "complained";

export interface NotificationPreferences {
  product_updates: boolean;
  activity: boolean;
}

export interface NotificationConsent {
  product_updates_at?: number;
  source?: "signup" | "settings" | "prompt" | "unsubscribe";
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  product_updates: false,
  activity: true,
};

export function normalizeLocale(input: unknown, fallback: EmailLocale = "es"): EmailLocale {
  if (input === "en" || input === "es") return input;
  if (typeof input === "string") {
    const lower = input.toLowerCase();
    if (lower.startsWith("en")) return "en";
    if (lower.startsWith("es")) return "es";
  }
  return fallback;
}

export function getEffectiveNotifications(
  prefs?: Partial<NotificationPreferences> | null,
): NotificationPreferences {
  return {
    product_updates:
      typeof prefs?.product_updates === "boolean"
        ? prefs.product_updates
        : DEFAULT_NOTIFICATION_PREFERENCES.product_updates,
    activity:
      typeof prefs?.activity === "boolean"
        ? prefs.activity
        : DEFAULT_NOTIFICATION_PREFERENCES.activity,
  };
}

export interface EmailMessage {
  to: string;
  from?: string;
  replyTo?: string;
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
  tags?: { name: string; value: string }[];
}

export interface EmailSendResult {
  id: string;
}

export interface EmailBatchItemResult {
  id?: string;
  error?: string;
}

export interface EmailProvider {
  readonly name: string;
  send(msg: EmailMessage): Promise<EmailSendResult>;
  sendBatch(msgs: EmailMessage[]): Promise<EmailBatchItemResult[]>;
}

export interface LocalizedText {
  en: string;
  es: string;
}

export type Audience =
  | { type: "all" }
  | { type: "uids"; uids: string[] }
  | { type: "emails"; emails: string[] }
  | {
      type: "segment";
      roles?: BandRole[];
      locale?: EmailLocale;
      bandId?: string;
      signedUpAfter?: string;
      activeWithinDays?: number;
    };

export type CampaignStatus = "draft" | "sending" | "sent" | "failed";

export interface CampaignCounts {
  targeted: number;
  sent: number;
  skipped: number;
  failed: number;
}

export interface EmailCampaign {
  id: string;
  subject: LocalizedText;
  bodyMarkdown: LocalizedText;
  category: CampaignCategory;
  audience: Audience;
  status: CampaignStatus;
  counts: CampaignCounts;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  sentAt?: number;
  lastError?: string;
}

export interface CampaignDelivery {
  id: string;
  uid: string;
  email: string;
  status: "sent" | "failed" | "skipped";
  providerMessageId?: string;
  error?: string;
  at: number;
}

export type ActivityEvent =
  | {
      kind: "song_shared";
      actorName: string;
      songId: string;
      songTitle: string;
    }
  | {
      kind: "setlist_shared";
      actorName: string;
      setlistId: string;
      setlistTitle: string;
    }
  | {
      kind: "band_added";
      actorName?: string;
      bandId: string;
      bandName: string;
    };

export const OnboardingRequestSchema = z.object({
  locale: z.enum(EMAIL_LOCALES).optional(),
  productUpdatesOptIn: z.boolean().optional(),
});

export const UpdateNotificationsSchema = z.object({
  locale: z.enum(EMAIL_LOCALES).optional(),
  product_updates: z.boolean().optional(),
  activity: z.boolean().optional(),
});

export const TokenPreferencesUpdateSchema = z.object({
  token: z.string().min(1),
  product_updates: z.boolean().optional(),
  activity: z.boolean().optional(),
});

const LocalizedTextSchema = z.object({
  en: z.string().min(1),
  es: z.string().min(1),
});

export const AudienceSchema: z.ZodType<Audience> = z.discriminatedUnion("type", [
  z.object({ type: z.literal("all") }),
  z.object({
    type: z.literal("uids"),
    uids: z.array(z.string().min(1)).min(1),
  }),
  z.object({
    type: z.literal("emails"),
    emails: z.array(z.string().email()).min(1),
  }),
  z.object({
    type: z.literal("segment"),
    roles: z.array(z.enum(BAND_ROLES)).optional(),
    locale: z.enum(EMAIL_LOCALES).optional(),
    bandId: z.string().min(1).optional(),
    signedUpAfter: z.string().min(1).optional(),
    activeWithinDays: z.number().int().positive().optional(),
  }),
]);

export const CreateCampaignSchema = z.object({
  subject: LocalizedTextSchema,
  bodyMarkdown: LocalizedTextSchema,
  category: z.enum(CAMPAIGN_CATEGORIES).default("product_updates"),
  audience: AudienceSchema,
});

export const TestCampaignSchema = z.object({
  to: z.string().email().optional(),
  locale: z.enum(EMAIL_LOCALES).optional(),
});
