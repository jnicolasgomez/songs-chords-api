import crypto from "node:crypto";
import type { Band } from "../../bands/types/types.ts";
import type { Store } from "../../songs/types/types.ts";
import type { UserProfile } from "../../users/components/controller.ts";
import { resolveAudience, type AuthClient, type AuthUserRecord } from "../audience.ts";
import { renderMarkdownToHtml, renderMarkdownToText } from "../markdown.ts";
import { ConsoleProvider, ResendProvider } from "../provider.ts";
import { createEmailService } from "../service.ts";
import { renderCampaignEmail } from "../templates/campaign.ts";
import { renderWelcomeEmail } from "../templates/welcome.ts";
import {
  signUnsubscribeToken,
  verifyResendWebhookSignature,
  verifyUnsubscribeToken,
} from "../tokens.ts";
import type { EmailBatchItemResult, EmailMessage, EmailProvider } from "../types.ts";

function makeMultiTableStore(seedUsers: UserProfile[] = []): Store<any> & {
  _tables: Map<string, Map<string, any>>;
} {
  const tables = new Map<string, Map<string, any>>();
  const usersMap = new Map<string, any>();
  for (const u of seedUsers) {
    usersMap.set(u.uid, { ...u, id: u.uid });
  }
  tables.set("users", usersMap);

  function tableMap(name: string): Map<string, any> {
    let m = tables.get(name);
    if (!m) {
      m = new Map<string, any>();
      tables.set(name, m);
    }
    return m;
  }

  return {
    _tables: tables,
    async list(table: string) {
      return [...tableMap(table).values()];
    },
    async get(table: string, id: string) {
      return tableMap(table).get(id) ?? null;
    },
    async byIdsArray(table: string, ids: string[]) {
      const m = tableMap(table);
      return ids.map((id) => m.get(id)).filter(Boolean);
    },
    async upsert(table: string, data: any) {
      const m = tableMap(table);
      const id = data.id || crypto.randomUUID();
      m.set(id, { ...(m.get(id) ?? {}), ...data, id });
      return { id };
    },
    async query() {
      return [];
    },
    async byUserId() {
      return [];
    },
    async listPublic() {
      return [];
    },
    async sharedWithUser() {
      return [];
    },
  };
}

function makeMockAuth(users: AuthUserRecord[]): AuthClient {
  const byUid = new Map(users.map((u) => [u.uid, u]));
  const byEmail = new Map(
    users.filter((u) => u.email).map((u) => [u.email!.toLowerCase(), u]),
  );
  return {
    async getUser(uid: string) {
      const u = byUid.get(uid);
      if (!u) throw new Error(`User not found: ${uid}`);
      return u;
    },
    async getUserByEmail(email: string) {
      const u = byEmail.get(email.toLowerCase());
      if (!u) throw new Error(`Email not found: ${email}`);
      return u;
    },
    async listUsers(maxResults = 1000, pageToken?: string) {
      const offset = pageToken ? Number(pageToken) : 0;
      const slice = users.slice(offset, offset + maxResults);
      const next = offset + maxResults < users.length ? String(offset + maxResults) : undefined;
      return { users: slice, pageToken: next };
    },
  };
}

function makeMockProvider(options?: {
  failBatchEmails?: Set<string>;
}): EmailProvider & {
  sent: EmailMessage[];
  batches: EmailMessage[][];
} {
  let seq = 1;
  const sent: EmailMessage[] = [];
  const batches: EmailMessage[][] = [];
  return {
    name: "mock",
    sent,
    batches,
    async send(msg: EmailMessage) {
      sent.push(msg);
      return { id: `msg-${seq++}` };
    },
    async sendBatch(msgs: EmailMessage[]): Promise<EmailBatchItemResult[]> {
      batches.push(msgs);
      return msgs.map((m) => {
        if (options?.failBatchEmails?.has(m.to)) {
          return { error: "Simulated delivery failure" };
        }
        sent.push(m);
        return { id: `batch-msg-${seq++}` };
      });
    },
  };
}

describe("Markdown rendering & sanitization", () => {
  test("escapes raw HTML tags and blocks unsafe javascript: links", () => {
    const md = [
      "# Hello <script>alert(1)</script>",
      "Click [good](https://www.bandmatemusic.com/chords) or [bad](javascript:alert(1)).",
      "",
      "- **Bold** and *italic* and `code <tag>`",
      "",
      "[!button Try Now](https://www.bandmatemusic.com)",
    ].join("\n");

    const html = renderMarkdownToHtml(md);
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain('href="https://www.bandmatemusic.com/chords"');
    expect(html).not.toContain("javascript:");
    expect(html).toContain("<strong");
    expect(html).toContain("Try Now</a>");

    const text = renderMarkdownToText(md);
    expect(text).toContain("good (https://www.bandmatemusic.com/chords)");
    expect(text).toContain("Try Now: https://www.bandmatemusic.com");
  });
});

describe("Templates", () => {
  test("renders welcome email in en and es", () => {
    const en = renderWelcomeEmail("en", {
      displayName: "Nico",
      appUrl: "https://www.bandmatemusic.com/chords",
      preferencesUrl: "https://www.bandmatemusic.com/email-preferences?token=abc",
    });
    expect(en.subject).toBe("Welcome to Bandmate!");
    expect(en.html).toContain("Hi Nico, welcome to Bandmate!");
    expect(en.text).toContain("Open Bandmate: https://www.bandmatemusic.com/chords");

    const es = renderWelcomeEmail("es", {
      appUrl: "https://www.bandmatemusic.com/chords",
      preferencesUrl: "https://www.bandmatemusic.com/email-preferences?token=abc",
    });
    expect(es.subject).toContain("Bandmate");
    expect(es.html).toContain("¡Te damos la bienvenida a Bandmate!");
  });

  test("interpolates {{name}} in campaign template", () => {
    const rendered = renderCampaignEmail("en", {
      subject: "Hey {{name}}, check out Nashville Numbers",
      bodyMarkdown: "Hi **{{name}}**, try the new mode!",
      displayName: "Carla",
      category: "product_updates",
      preferencesUrl: "https://www.bandmatemusic.com/email-preferences",
      unsubscribeUrl: "https://api.example.com/api/email/unsubscribe?token=xyz",
    });
    expect(rendered.subject).toBe("Hey Carla, check out Nashville Numbers");
    expect(rendered.html).toContain("Carla");
    expect(rendered.html).toContain("Unsubscribe");
  });
});

describe("Signed tokens & webhook verification", () => {
  const secret = "unit-test-secret-key";

  test("signs and verifies unsubscribe token", () => {
    const token = signUnsubscribeToken(
      { uid: "u-123", category: "product_updates", now: 1_000_000 },
      secret,
    );
    const verified = verifyUnsubscribeToken(token, { secret, now: 1_050_000 });
    expect(verified.uid).toBe("u-123");
    expect(verified.category).toBe("product_updates");
  });

  test("rejects tampered or expired tokens", () => {
    const token = signUnsubscribeToken(
      { uid: "u-123", category: "all", ttlMs: 1000, now: 5000 },
      secret,
    );
    expect(() =>
      verifyUnsubscribeToken(`${token}x`, { secret, now: 5500 }),
    ).toThrow("INVALID_TOKEN");
    expect(() =>
      verifyUnsubscribeToken(token, { secret, now: 7000 }),
    ).toThrow("TOKEN_EXPIRED");
  });

  test("verifies Resend Svix webhook signature", () => {
    const rawKey = Buffer.from("0123456789abcdef0123456789abcdef").toString("base64");
    const whSecret = `whsec_${rawKey}`;
    const rawBody = JSON.stringify({
      type: "email.bounced",
      data: { to: ["bounce@example.com"] },
    });
    const svixId = "msg_abc123";
    const nowMs = 1_700_000_000_000;
    const svixTimestamp = String(Math.floor(nowMs / 1000));
    const sig = crypto
      .createHmac("sha256", Buffer.from(rawKey, "base64"))
      .update(`${svixId}.${svixTimestamp}.${rawBody}`, "utf8")
      .digest("base64");

    expect(
      verifyResendWebhookSignature({
        rawBody,
        svixId,
        svixTimestamp,
        svixSignature: `v1,invalid v1,${sig}`,
        secret: whSecret,
        nowMs,
      }),
    ).toBe(true);

    expect(
      verifyResendWebhookSignature({
        rawBody,
        svixId,
        svixTimestamp: String(Math.floor(nowMs / 1000) - 600),
        svixSignature: `v1,${sig}`,
        secret: whSecret,
        nowMs,
      }),
    ).toBe(false);
  });
});

describe("Providers", () => {
  test("ResendProvider sends single and batch emails", async () => {
    const calls: Array<{ url: string; body: any }> = [];
    const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = String(url);
      const parsedBody = init?.body ? JSON.parse(String(init.body)) : null;
      calls.push({ url: urlStr, body: parsedBody });
      if (urlStr.endsWith("/emails/batch")) {
        return new Response(
          JSON.stringify({ data: [{ id: "b1" }, { id: "b2" }] }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ id: "single-1" }), { status: 200 });
    }) as typeof fetch;

    const provider = new ResendProvider({
      apiKey: "re_test_123",
      fetchImpl: fakeFetch,
    });

    const single = await provider.send({
      to: "a@example.com",
      subject: "Hi",
      html: "<p>Hi</p>",
      text: "Hi",
    });
    expect(single.id).toBe("single-1");

    const batch = await provider.sendBatch([
      { to: "a@example.com", subject: "1", html: "1", text: "1" },
      { to: "b@example.com", subject: "2", html: "2", text: "2" },
    ]);
    expect(batch).toEqual([{ id: "b1" }, { id: "b2" }]);
    expect(calls).toHaveLength(2);
  });

  test("ConsoleProvider records sent messages", async () => {
    const provider = new ConsoleProvider();
    const res = await provider.send({
      to: "dev@example.com",
      subject: "Local test",
      html: "<p>Test</p>",
      text: "Test",
    });
    expect(res.id).toMatch(/^console-/);
    expect(provider.sent).toHaveLength(1);
  });
});

describe("Audience resolver", () => {
  const auth = makeMockAuth([
    { uid: "u1", email: "u1@example.com", displayName: "U1", metadata: { creationTime: "2026-12-20T00:00:00Z" } },
    { uid: "u2", email: "u2@example.com", displayName: "U2", metadata: { creationTime: "2026-12-10T00:00:00Z" } },
    { uid: "u3", email: "u3@example.com", displayName: "U3", disabled: true },
    { uid: "u4", email: "u4@example.com", displayName: "U4" },
    { uid: "u5", email: "u5@example.com", displayName: "U5" },
  ]);

  const store = makeMultiTableStore([
    { uid: "u1", roles: ["guitarist"], locale: "en", notifications: { product_updates: true, activity: true } },
    { uid: "u2", roles: ["drummer"], locale: "es", notifications: { product_updates: false, activity: true } },
    { uid: "u3", roles: ["singer"], notifications: { product_updates: true, activity: true } },
    { uid: "u4", roles: ["guitarist"], emailSuppressed: "bounced", notifications: { product_updates: true, activity: true } },
    { uid: "u5", roles: ["singer"], locale: "es", notifications: { product_updates: true, activity: true } },
  ]);

  test("filters out opted-out, disabled, and suppressed users for product_updates", async () => {
    const res = await resolveAudience({ type: "all" }, "product_updates", { auth, store });
    expect(res.recipients.map((r) => r.uid)).toEqual(["u1", "u5"]);
    expect(res.targeted).toBe(2);
    expect(res.skipped).toBe(3); // u2 opted out, u3 disabled, u4 bounced
  });

  test("includes opted-out users for transactional notices while still dropping disabled & suppressed", async () => {
    const res = await resolveAudience({ type: "all" }, "transactional", { auth, store });
    expect(res.recipients.map((r) => r.uid)).toEqual(["u1", "u2", "u5"]);
    expect(res.skipped).toBe(2);
  });

  test("filters segment by role, locale, and bandId", async () => {
    const byRole = await resolveAudience(
      { type: "segment", roles: ["guitarist"] },
      "product_updates",
      { auth, store },
    );
    expect(byRole.recipients.map((r) => r.uid)).toEqual(["u1"]);

    const byBand = await resolveAudience(
      { type: "segment", bandId: "band-1" },
      "product_updates",
      {
        auth,
        store,
        getBandById: async (id: string): Promise<Band | null> =>
          id === "band-1"
            ? { id: "band-1", name: "The Band", created_by: "u5", members: ["u2", "u5"] }
            : null,
      },
    );
    expect(byBand.recipients.map((r) => r.uid)).toEqual(["u5"]);
    expect(byBand.skipped).toBe(1); // u2 opted out
  });
});

describe("EmailService: welcome, campaigns, resume, activity, webhooks", () => {
  const nowMs = Date.parse("2026-12-21T18:00:00Z");

  test("maybeSendWelcomeEmail is atomic/idempotent and skips pre-existing old accounts", async () => {
    const auth = makeMockAuth([
      {
        uid: "new-user",
        email: "new@example.com",
        displayName: "Newbie",
        metadata: { creationTime: "2026-12-21T17:55:00Z" },
      },
      {
        uid: "old-user",
        email: "old@example.com",
        displayName: "Veteran",
        metadata: { creationTime: "2026-11-01T00:00:00Z" },
      },
    ]);
    const store = makeMultiTableStore();
    const provider = makeMockProvider();
    const service = createEmailService({
      provider,
      store,
      auth,
      config: {
        tokenSecret: "test-secret",
        welcomeLaunchAfter: "2026-12-21T00:00:00Z",
        now: () => nowMs,
      },
    });

    // Two concurrent calls (e.g., two tabs) -> exactly one email sent
    const [r1, r2] = await Promise.all([
      service.maybeSendWelcomeEmail("new-user", "en"),
      service.maybeSendWelcomeEmail("new-user", "en"),
    ]);
    expect([r1, r2].filter(Boolean)).toHaveLength(1);
    expect(provider.sent).toHaveLength(1);
    expect(provider.sent[0].to).toBe("new@example.com");

    // Pre-launch existing user -> skipped
    const oldSent = await service.maybeSendWelcomeEmail("old-user", "en");
    expect(oldSent).toBe(false);
    expect(provider.sent).toHaveLength(1);
  });

  test("sendCampaign batches deliveries and resumes cleanly without duplicating sent emails", async () => {
    const auth = makeMockAuth([
      { uid: "u1", email: "u1@example.com", displayName: "One" },
      { uid: "u2", email: "u2@example.com", displayName: "Two" },
      { uid: "u3", email: "u3@example.com", displayName: "Three" },
    ]);
    const store = makeMultiTableStore([
      { uid: "u1", roles: [], locale: "en", notifications: { product_updates: true, activity: true } },
      { uid: "u2", roles: [], locale: "es", notifications: { product_updates: true, activity: true } },
      { uid: "u3", roles: [], locale: "en", notifications: { product_updates: true, activity: true } },
    ]);

    const failSet = new Set<string>(["u2@example.com"]);
    const provider = makeMockProvider({ failBatchEmails: failSet });

    const service = createEmailService({
      provider,
      store,
      auth,
      config: {
        tokenSecret: "test-secret",
        batchSize: 2,
        batchDelayMs: 0,
        now: () => nowMs,
      },
    });

    const draft = await service.createCampaign(
      {
        subject: { en: "Hello {{name}}", es: "Hola {{name}}" },
        bodyMarkdown: { en: "Update body", es: "Cuerpo de novedad" },
        category: "product_updates",
        audience: { type: "all" },
      },
      "admin-uid",
    );

    const firstRun = await service.sendCampaign(draft.id);
    expect(firstRun.counts).toEqual({
      targeted: 3,
      sent: 2,
      skipped: 0,
      failed: 1,
    });
    expect(provider.sent.map((m) => m.to)).toEqual(["u1@example.com", "u3@example.com"]);
    expect(provider.sent[0].headers?.["List-Unsubscribe-Post"]).toBe(
      "List-Unsubscribe=One-Click",
    );

    // Fix transient error and resume by resetting status to draft/sending
    failSet.clear();
    await store.upsert("email_campaigns", { ...firstRun, status: "sending" });
    const resumed = await service.sendCampaign(draft.id);
    expect(resumed.counts).toEqual({
      targeted: 3,
      sent: 3,
      skipped: 0,
      failed: 0,
    });
    // Total sent across both runs is 3 (u1 and u3 were NOT emailed twice!)
    expect(provider.sent).toHaveLength(3);
    expect(provider.sent[2].to).toBe("u2@example.com");
    expect(provider.sent[2].subject).toBe("Hola Two");
  });

  test("unsubscribeWithToken flips category preference and notifyActivity respects it", async () => {
    const auth = makeMockAuth([
      { uid: "u1", email: "u1@example.com", displayName: "One" },
    ]);
    const store = makeMultiTableStore([
      { uid: "u1", roles: [], locale: "en", notifications: { product_updates: true, activity: true } },
    ]);
    const provider = makeMockProvider();
    const service = createEmailService({
      provider,
      store,
      auth,
      config: { tokenSecret: "test-secret", now: () => nowMs },
    });

    // Activity email succeeds initially
    const sent1 = await service.notifyActivity(
      "u1",
      { kind: "song_shared", actorName: "Carlos", songId: "s1", songTitle: "Wonderwall" },
      "actor-uid",
    );
    expect(sent1).toBe(true);
    expect(provider.sent).toHaveLength(1);

    // Unsubscribe from activity via signed token
    const token = signUnsubscribeToken(
      { uid: "u1", category: "activity", now: nowMs },
      "test-secret",
    );
    const unsub = await service.unsubscribeWithToken(token);
    expect(unsub.notifications).toEqual({ product_updates: true, activity: false });

    // Activity email is now suppressed, while product_updates remains enabled
    const sent2 = await service.notifyActivity(
      "u1",
      { kind: "song_shared", actorName: "Carlos", songId: "s2", songTitle: "Creep" },
      "actor-uid",
    );
    expect(sent2).toBe(false);
    expect(provider.sent).toHaveLength(1);
  });

  test("handleResendWebhook marks bounced user as suppressed", async () => {
    const rawKey = Buffer.from("0123456789abcdef0123456789abcdef").toString("base64");
    const webhookSecret = `whsec_${rawKey}`;
    const auth = makeMockAuth([
      { uid: "u-bounce", email: "bounce@example.com" },
    ]);
    const store = makeMultiTableStore([{ uid: "u-bounce", roles: [] }]);
    const provider = makeMockProvider();
    const service = createEmailService({
      provider,
      store,
      auth,
      config: { webhookSecret, now: () => nowMs },
    });

    const rawBody = JSON.stringify({
      type: "email.bounced",
      data: { to: ["bounce@example.com"] },
    });
    const svixId = "msg_1";
    const svixTimestamp = String(Math.floor(nowMs / 1000));
    const sig = crypto
      .createHmac("sha256", Buffer.from(rawKey, "base64"))
      .update(`${svixId}.${svixTimestamp}.${rawBody}`, "utf8")
      .digest("base64");

    const res = await service.handleResendWebhook(rawBody, {
      svixId,
      svixTimestamp,
      svixSignature: `v1,${sig}`,
    });
    expect(res).toEqual({ processed: true, suppressedUids: ["u-bounce"] });
    const updated = await store.get("users", "u-bounce");
    expect(updated.emailSuppressed).toBe("bounced");
  });
});
