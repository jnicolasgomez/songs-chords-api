import crypto from "node:crypto";
import * as Sentry from "@sentry/node";
import type { Band } from "../bands/types/types.ts";
import type { Store } from "../songs/types/types.ts";
import type { UserProfile } from "../users/components/controller.ts";
import { chunkArray } from "../utils/array.ts";
import logger from "../utils/logger.ts";
import { resolveAudience, type AuthClient } from "./audience.ts";
import { renderActivityEmail } from "./templates/activity.ts";
import { renderCampaignEmail } from "./templates/campaign.ts";
import { renderWelcomeEmail } from "./templates/welcome.ts";
import {
  signUnsubscribeToken,
  verifyResendWebhookSignature,
  verifyUnsubscribeToken,
  type UnsubscribeScope,
} from "./tokens.ts";
import {
  getEffectiveNotifications,
  normalizeLocale,
  type ActivityEvent,
  type Audience,
  type CampaignCategory,
  type CampaignDelivery,
  type EmailCampaign,
  type EmailLocale,
  type EmailMessage,
  type EmailProvider,
  type EmailSuppressionReason,
  type LocalizedText,
  type NotificationPreferences,
} from "./types.ts";

export interface EmailServiceConfig {
  appBaseUrl?: string;
  apiBaseUrl?: string;
  usersTable?: string;
  campaignsTable?: string;
  tokenSecret?: string;
  webhookSecret?: string;
  welcomeLaunchAfter?: string;
  welcomeMaxAccountAgeMs?: number;
  batchSize?: number;
  batchDelayMs?: number;
  now?: () => number;
}

export interface EmailServiceDeps {
  provider: EmailProvider;
  store: Store<any>;
  auth: AuthClient;
  getBandById?: (bandId: string) => Promise<Band | null>;
  claimFieldIfUnset?: (
    collectionName: string,
    id: string,
    field: string,
    value: number,
  ) => Promise<boolean>;
  config?: EmailServiceConfig;
}

export function createEmailService(deps: EmailServiceDeps) {
  const cfg = deps.config ?? {};
  const appBaseUrl = (
    cfg.appBaseUrl ||
    process.env.APP_BASE_URL ||
    "https://www.bandmatemusic.com"
  ).replace(/\/$/, "");
  const apiBaseUrl = (
    cfg.apiBaseUrl ||
    process.env.API_PUBLIC_URL ||
    "https://vertigox.ue.r.appspot.com"
  ).replace(/\/$/, "");
  const usersTable = cfg.usersTable || process.env.USERS_TABLE_NAME || "users";
  const campaignsTable =
    cfg.campaignsTable || process.env.EMAIL_CAMPAIGNS_TABLE_NAME || "email_campaigns";
  const batchSize = Math.min(Math.max(cfg.batchSize ?? 100, 1), 100);
  const batchDelayMs =
    cfg.batchDelayMs ??
    (process.env.EMAIL_BATCH_DELAY_MS ? Number(process.env.EMAIL_BATCH_DELAY_MS) : 600);
  const welcomeMaxAccountAgeMs =
    cfg.welcomeMaxAccountAgeMs ??
    Number(process.env.WELCOME_MAX_ACCOUNT_AGE_HOURS || 48) * 3600 * 1000;
  const nowFn = cfg.now ?? (() => Date.now());

  const claimLocks = new Map<string, Promise<unknown>>();

  function deliveriesTable(campaignId: string): string {
    return `${campaignsTable}/${campaignId}/deliveries`;
  }

  function buildUnsubscribeLinks(uid: string, category: UnsubscribeScope) {
    const token = signUnsubscribeToken(
      { uid, category, now: nowFn() },
      cfg.tokenSecret,
    );
    const encoded = encodeURIComponent(token);
    return {
      token,
      unsubscribeUrl: `${apiBaseUrl}/api/email/unsubscribe?token=${encoded}`,
      preferencesUrl: `${appBaseUrl}/email-preferences?token=${encoded}`,
    };
  }

  function buildListUnsubscribeHeaders(unsubscribeUrl: string): Record<string, string> {
    return {
      "List-Unsubscribe": `<${unsubscribeUrl}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    };
  }

  async function claimWelcomeSlot(uid: string, timestamp: number): Promise<boolean> {
    if (deps.claimFieldIfUnset) {
      return deps.claimFieldIfUnset(usersTable, uid, "welcomeEmailSentAt", timestamp);
    }

    // Fallback for in-memory mock stores: serialize claims per UID
    const prev = claimLocks.get(uid) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    claimLocks.set(uid, prev.then(() => gate));

    await prev;
    try {
      const existing = (await deps.store.get(usersTable, uid)) as UserProfile | null;
      if (existing?.welcomeEmailSentAt) {
        return false;
      }
      await deps.store.upsert(usersTable, {
        id: uid,
        uid,
        roles: existing?.roles ?? [],
        welcomeEmailSentAt: timestamp,
        updated_at: timestamp,
      });
      return true;
    } finally {
      release();
      if (claimLocks.get(uid) === gate) {
        claimLocks.delete(uid);
      }
    }
  }

  function isEligibleForWelcomeByCreationTime(creationTime?: string): boolean {
    if (!creationTime) return true;
    const createdMs = Date.parse(creationTime);
    if (!Number.isFinite(createdMs)) return true;

    const launchIso = cfg.welcomeLaunchAfter || process.env.WELCOME_EMAIL_LAUNCH_AFTER;
    if (launchIso) {
      const launchMs = Date.parse(launchIso);
      if (Number.isFinite(launchMs) && createdMs < launchMs) {
        return false;
      }
    }

    const ageMs = nowFn() - createdMs;
    if (welcomeMaxAccountAgeMs > 0 && ageMs > welcomeMaxAccountAgeMs) {
      return false;
    }
    return true;
  }

  async function maybeSendWelcomeEmail(
    uid: string,
    localeHint?: EmailLocale,
  ): Promise<boolean> {
    try {
      const userRecord = await deps.auth.getUser(uid);
      if (!userRecord.email || userRecord.disabled) {
        return false;
      }
      if (!isEligibleForWelcomeByCreationTime(userRecord.metadata?.creationTime)) {
        return false;
      }

      const profile = (await deps.store.get(usersTable, uid)) as UserProfile | null;
      if (profile?.welcomeEmailSentAt || profile?.emailSuppressed) {
        return false;
      }

      const claimed = await claimWelcomeSlot(uid, nowFn());
      if (!claimed) {
        return false;
      }

      const locale = normalizeLocale(localeHint ?? profile?.locale, "es");
      const links = buildUnsubscribeLinks(uid, "all");
      const rendered = renderWelcomeEmail(locale, {
        displayName: userRecord.displayName,
        appUrl: `${appBaseUrl}/chords`,
        preferencesUrl: links.preferencesUrl,
      });

      await deps.provider.send({
        to: userRecord.email,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        tags: [
          { name: "type", value: "welcome" },
          { name: "locale", value: locale },
        ],
      });

      logger.info("Welcome email sent", { uid, locale, provider: deps.provider.name });
      return true;
    } catch (err) {
      logger.error("Failed to send welcome email", {
        uid,
        error: err instanceof Error ? err.message : String(err),
      });
      Sentry.captureException(err);
      return false;
    }
  }

  async function unsubscribeWithToken(token: string): Promise<{
    uid: string;
    category: UnsubscribeScope;
    notifications: NotificationPreferences;
  }> {
    const payload = verifyUnsubscribeToken(token, {
      secret: cfg.tokenSecret,
      now: nowFn(),
    });
    const existing = (await deps.store.get(usersTable, payload.uid)) as UserProfile | null;
    const current = getEffectiveNotifications(existing?.notifications);

    const updated: NotificationPreferences = {
      product_updates:
        payload.category === "product_updates" || payload.category === "all"
          ? false
          : current.product_updates,
      activity:
        payload.category === "activity" || payload.category === "all"
          ? false
          : current.activity,
    };

    const now = nowFn();
    await deps.store.upsert(usersTable, {
      id: payload.uid,
      uid: payload.uid,
      roles: existing?.roles ?? [],
      notifications: updated,
      consent: {
        ...(existing?.consent ?? {}),
        ...(payload.category === "product_updates" || payload.category === "all"
          ? { product_updates_at: now, source: "unsubscribe" as const }
          : {}),
      },
      updated_at: now,
    });

    return {
      uid: payload.uid,
      category: payload.category,
      notifications: updated,
    };
  }

  async function getPreferencesByToken(token: string): Promise<{
    uid: string;
    locale: EmailLocale;
    notifications: NotificationPreferences;
  }> {
    const payload = verifyUnsubscribeToken(token, {
      secret: cfg.tokenSecret,
      now: nowFn(),
    });
    const existing = (await deps.store.get(usersTable, payload.uid)) as UserProfile | null;
    return {
      uid: payload.uid,
      locale: normalizeLocale(existing?.locale, "es"),
      notifications: getEffectiveNotifications(existing?.notifications),
    };
  }

  async function updatePreferencesByToken(
    token: string,
    patch: Partial<NotificationPreferences>,
  ): Promise<{
    uid: string;
    notifications: NotificationPreferences;
  }> {
    const payload = verifyUnsubscribeToken(token, {
      secret: cfg.tokenSecret,
      now: nowFn(),
    });
    const existing = (await deps.store.get(usersTable, payload.uid)) as UserProfile | null;
    const current = getEffectiveNotifications(existing?.notifications);
    const updated: NotificationPreferences = {
      product_updates:
        typeof patch.product_updates === "boolean"
          ? patch.product_updates
          : current.product_updates,
      activity:
        typeof patch.activity === "boolean" ? patch.activity : current.activity,
    };

    const now = nowFn();
    await deps.store.upsert(usersTable, {
      id: payload.uid,
      uid: payload.uid,
      roles: existing?.roles ?? [],
      notifications: updated,
      ...(typeof patch.product_updates === "boolean"
        ? {
            consent: {
              product_updates_at: now,
              source: "settings" as const,
            },
          }
        : {}),
      updated_at: now,
    });

    return { uid: payload.uid, notifications: updated };
  }

  async function createCampaign(
    input: {
      subject: LocalizedText;
      bodyMarkdown: LocalizedText;
      category?: CampaignCategory;
      audience: Audience;
    },
    createdBy: string,
  ): Promise<EmailCampaign> {
    const now = nowFn();
    const id = crypto.randomUUID();
    const campaign: EmailCampaign = {
      id,
      subject: input.subject,
      bodyMarkdown: input.bodyMarkdown,
      category: input.category ?? "product_updates",
      audience: input.audience,
      status: "draft",
      counts: { targeted: 0, sent: 0, skipped: 0, failed: 0 },
      createdBy,
      createdAt: now,
      updatedAt: now,
    };
    await deps.store.upsert(campaignsTable, campaign);
    return campaign;
  }

  async function getCampaign(id: string): Promise<EmailCampaign> {
    const campaign = (await deps.store.get(campaignsTable, id)) as EmailCampaign | null;
    if (!campaign) {
      throw Object.assign(new Error("Campaign not found"), { status: 404 });
    }
    return campaign;
  }

  async function listCampaigns(): Promise<EmailCampaign[]> {
    const all = (await deps.store.list(campaignsTable)) as EmailCampaign[];
    return [...all].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  }

  async function previewCampaign(id: string): Promise<{
    campaign: EmailCampaign;
    recipientCount: number;
    skippedCount: number;
    localeBreakdown: Record<EmailLocale, number>;
    preview: Record<EmailLocale, { subject: string; html: string; text: string }>;
  }> {
    const campaign = await getCampaign(id);
    const resolution = await resolveAudience(campaign.audience, campaign.category, {
      auth: deps.auth,
      store: deps.store,
      usersTable,
      getBandById: deps.getBandById,
      nowMs: nowFn(),
    });

    const localeBreakdown: Record<EmailLocale, number> = { en: 0, es: 0 };
    for (const r of resolution.recipients) {
      localeBreakdown[r.locale]++;
    }

    const samplePrefsUrl = `${appBaseUrl}/email-preferences`;
    const sampleUnsubUrl =
      campaign.category === "product_updates"
        ? `${apiBaseUrl}/api/email/unsubscribe?token=preview`
        : undefined;

    const preview = {
      en: renderCampaignEmail("en", {
        subject: campaign.subject.en,
        bodyMarkdown: campaign.bodyMarkdown.en,
        displayName: "Alex",
        category: campaign.category,
        preferencesUrl: samplePrefsUrl,
        unsubscribeUrl: sampleUnsubUrl,
      }),
      es: renderCampaignEmail("es", {
        subject: campaign.subject.es,
        bodyMarkdown: campaign.bodyMarkdown.es,
        displayName: "Alex",
        category: campaign.category,
        preferencesUrl: samplePrefsUrl,
        unsubscribeUrl: sampleUnsubUrl,
      }),
    };

    return {
      campaign,
      recipientCount: resolution.targeted,
      skippedCount: resolution.skipped,
      localeBreakdown,
      preview,
    };
  }

  async function sendTestCampaign(
    id: string,
    adminUid: string,
    options?: { to?: string; locale?: EmailLocale },
  ): Promise<{ to: string; messageId: string; locale: EmailLocale }> {
    const campaign = await getCampaign(id);
    const adminUser = await deps.auth.getUser(adminUid);
    const adminProfile = (await deps.store.get(
      usersTable,
      adminUid,
    )) as UserProfile | null;

    const to = options?.to || adminUser.email;
    if (!to) {
      throw Object.assign(new Error("No target email address for test send"), {
        status: 400,
      });
    }

    const locale = normalizeLocale(options?.locale ?? adminProfile?.locale, "es");
    const links = buildUnsubscribeLinks(
      adminUid,
      campaign.category === "product_updates" ? "product_updates" : "all",
    );

    const rendered = renderCampaignEmail(locale, {
      subject: `[TEST] ${campaign.subject[locale]}`,
      bodyMarkdown: campaign.bodyMarkdown[locale],
      displayName: adminUser.displayName,
      category: campaign.category,
      preferencesUrl: links.preferencesUrl,
      unsubscribeUrl:
        campaign.category === "product_updates" ? links.unsubscribeUrl : undefined,
    });

    const result = await deps.provider.send({
      to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      headers:
        campaign.category === "product_updates"
          ? buildListUnsubscribeHeaders(links.unsubscribeUrl)
          : undefined,
      tags: [
        { name: "type", value: "campaign_test" },
        { name: "campaign_id", value: campaign.id },
      ],
    });

    return { to, messageId: result.id, locale };
  }

  async function sendCampaign(id: string): Promise<EmailCampaign> {
    const campaign = await getCampaign(id);
    if (campaign.status === "sent") {
      return campaign;
    }

    try {
      const startTime = nowFn();
      campaign.status = "sending";
      campaign.lastError = undefined;
      campaign.updatedAt = startTime;
      await deps.store.upsert(campaignsTable, campaign);

      const resolution = await resolveAudience(campaign.audience, campaign.category, {
        auth: deps.auth,
        store: deps.store,
        usersTable,
        getBandById: deps.getBandById,
        nowMs: nowFn(),
      });

      const delivTable = deliveriesTable(id);
      const existingDeliveries = (await deps.store.list(
        delivTable,
      )) as CampaignDelivery[];
      const alreadySentUids = new Set(
        existingDeliveries.filter((d) => d.status === "sent").map((d) => d.uid),
      );

      let sentCount = alreadySentUids.size;
      let failedCount = 0;

      const pendingRecipients = resolution.recipients.filter(
        (r) => !alreadySentUids.has(r.uid),
      );

      const chunks = chunkArray(pendingRecipients, batchSize);

      for (let chunkIdx = 0; chunkIdx < chunks.length; chunkIdx++) {
        const chunk = chunks[chunkIdx];
        const messages: EmailMessage[] = chunk.map((recipient) => {
          const scope: UnsubscribeScope =
            campaign.category === "product_updates" ? "product_updates" : "all";
          const links = buildUnsubscribeLinks(recipient.uid, scope);
          const rendered = renderCampaignEmail(recipient.locale, {
            subject: campaign.subject[recipient.locale],
            bodyMarkdown: campaign.bodyMarkdown[recipient.locale],
            displayName: recipient.displayName,
            category: campaign.category,
            preferencesUrl: links.preferencesUrl,
            unsubscribeUrl:
              campaign.category === "product_updates"
                ? links.unsubscribeUrl
                : undefined,
          });

          return {
            to: recipient.email,
            subject: rendered.subject,
            html: rendered.html,
            text: rendered.text,
            headers:
              campaign.category === "product_updates"
                ? buildListUnsubscribeHeaders(links.unsubscribeUrl)
                : undefined,
            tags: [
              { name: "type", value: "campaign" },
              { name: "campaign_id", value: campaign.id },
              { name: "locale", value: recipient.locale },
            ],
          };
        });

        const results = await deps.provider.sendBatch(messages);
        const batchTime = nowFn();

        for (let i = 0; i < chunk.length; i++) {
          const recipient = chunk[i];
          const itemResult = results[i];
          const succeeded = Boolean(itemResult?.id && !itemResult?.error);

          if (succeeded) {
            sentCount++;
          } else {
            failedCount++;
          }

          const delivery: CampaignDelivery = {
            id: recipient.uid,
            uid: recipient.uid,
            email: recipient.email,
            status: succeeded ? "sent" : "failed",
            ...(itemResult?.id ? { providerMessageId: itemResult.id } : {}),
            ...(itemResult?.error ? { error: itemResult.error } : {}),
            at: batchTime,
          };
          await deps.store.upsert(delivTable, delivery);
        }

        campaign.counts = {
          targeted: resolution.targeted,
          sent: sentCount,
          skipped: resolution.skipped,
          failed: failedCount,
        };
        campaign.updatedAt = batchTime;
        await deps.store.upsert(campaignsTable, campaign);

        if (batchDelayMs > 0 && chunkIdx < chunks.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, batchDelayMs));
        }
      }

      const doneAt = nowFn();
      campaign.counts = {
        targeted: resolution.targeted,
        sent: sentCount,
        skipped: resolution.skipped,
        failed: failedCount,
      };
      campaign.status =
        failedCount > 0 && sentCount === 0 ? "failed" : "sent";
      campaign.sentAt = doneAt;
      campaign.updatedAt = doneAt;
      await deps.store.upsert(campaignsTable, campaign);

      logger.info("Campaign finished", {
        campaignId: id,
        status: campaign.status,
        counts: campaign.counts,
      });

      return campaign;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      campaign.status = "failed";
      campaign.lastError = msg;
      campaign.updatedAt = nowFn();
      await deps.store.upsert(campaignsTable, campaign);
      logger.error("Campaign send failed", { campaignId: id, error: msg });
      Sentry.captureException(err);
      throw err;
    }
  }

  async function notifyActivity(
    recipientUid: string,
    event: ActivityEvent,
    actorUid?: string,
  ): Promise<boolean> {
    if (actorUid && actorUid === recipientUid) {
      return false;
    }
    try {
      const [recipientUser, profile] = await Promise.all([
        deps.auth.getUser(recipientUid),
        deps.store.get(usersTable, recipientUid) as Promise<UserProfile | null>,
      ]);

      if (!recipientUser.email || recipientUser.disabled) {
        return false;
      }
      if (profile?.emailSuppressed) {
        return false;
      }
      const prefs = getEffectiveNotifications(profile?.notifications);
      if (!prefs.activity) {
        return false;
      }

      const locale = normalizeLocale(profile?.locale, "es");
      const links = buildUnsubscribeLinks(recipientUid, "activity");
      const rendered = renderActivityEmail(locale, {
        event,
        appBaseUrl,
        preferencesUrl: links.preferencesUrl,
        unsubscribeUrl: links.unsubscribeUrl,
      });

      await deps.provider.send({
        to: recipientUser.email,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        headers: buildListUnsubscribeHeaders(links.unsubscribeUrl),
        tags: [
          { name: "type", value: "activity" },
          { name: "event", value: event.kind },
        ],
      });
      return true;
    } catch (err) {
      logger.error("Failed to send activity email", {
        recipientUid,
        event: event.kind,
        error: err instanceof Error ? err.message : String(err),
      });
      Sentry.captureException(err);
      return false;
    }
  }

  async function handleResendWebhook(
    rawBody: string,
    headers: {
      svixId?: string;
      svixTimestamp?: string;
      svixSignature?: string;
    },
  ): Promise<{ processed: boolean; suppressedUids: string[] }> {
    const secret = cfg.webhookSecret || process.env.RESEND_WEBHOOK_SECRET;
    if (!secret) {
      throw Object.assign(new Error("Webhook secret not configured"), { status: 503 });
    }

    const valid = verifyResendWebhookSignature({
      rawBody,
      svixId: headers.svixId,
      svixTimestamp: headers.svixTimestamp,
      svixSignature: headers.svixSignature,
      secret,
      nowMs: nowFn(),
    });
    if (!valid) {
      throw Object.assign(new Error("INVALID_WEBHOOK_SIGNATURE"), { status: 401 });
    }

    const event = JSON.parse(rawBody) as {
      type?: string;
      data?: { to?: string[] | string };
    };

    let reason: EmailSuppressionReason | null = null;
    if (event.type === "email.bounced") reason = "bounced";
    if (event.type === "email.complained") reason = "complained";

    if (!reason) {
      return { processed: false, suppressedUids: [] };
    }

    const rawTo = event.data?.to;
    const emails = Array.isArray(rawTo)
      ? rawTo
      : typeof rawTo === "string"
        ? [rawTo]
        : [];

    const suppressedUids: string[] = [];
    for (const email of emails) {
      try {
        const user = await deps.auth.getUserByEmail(email);
        const existing = (await deps.store.get(usersTable, user.uid)) as UserProfile | null;
        await deps.store.upsert(usersTable, {
          id: user.uid,
          uid: user.uid,
          roles: existing?.roles ?? [],
          emailSuppressed: reason,
          updated_at: nowFn(),
        });
        suppressedUids.push(user.uid);
        logger.warn("Suppressed user email after webhook", {
          uid: user.uid,
          reason,
        });
      } catch {
        // Recipient is not a Firebase user — ignore safely.
      }
    }

    return { processed: true, suppressedUids };
  }

  return {
    appBaseUrl,
    apiBaseUrl,
    maybeSendWelcomeEmail,
    unsubscribeWithToken,
    getPreferencesByToken,
    updatePreferencesByToken,
    createCampaign,
    getCampaign,
    listCampaigns,
    previewCampaign,
    sendTestCampaign,
    sendCampaign,
    notifyActivity,
    handleResendWebhook,
  };
}

export type EmailService = ReturnType<typeof createEmailService>;
