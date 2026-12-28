import crypto from "node:crypto";
import type { NotificationCategory } from "./types.ts";

export type UnsubscribeScope = NotificationCategory | "all";

export interface UnsubscribeTokenPayload {
  uid: string;
  category: UnsubscribeScope;
  iat: number;
  exp: number;
}

const DEFAULT_TTL_MS = 180 * 24 * 60 * 60 * 1000; // 180 days
const DEV_FALLBACK_SECRET = "bandmate-dev-only-email-token-secret";

function resolveSecret(explicitSecret?: string): string {
  const secret = explicitSecret || process.env.EMAIL_TOKEN_SECRET;
  if (secret) return secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error("EMAIL_TOKEN_SECRET must be set in production");
  }
  return DEV_FALLBACK_SECRET;
}

function hmacBase64Url(data: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(data).digest("base64url");
}

export function signUnsubscribeToken(
  params: { uid: string; category: UnsubscribeScope; ttlMs?: number; now?: number },
  explicitSecret?: string,
): string {
  const secret = resolveSecret(explicitSecret);
  const now = params.now ?? Date.now();
  const ttlMs = params.ttlMs ?? DEFAULT_TTL_MS;
  const payload: UnsubscribeTokenPayload = {
    uid: params.uid,
    category: params.category,
    iat: now,
    exp: now + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = hmacBase64Url(encoded, secret);
  return `${encoded}.${sig}`;
}

export function verifyUnsubscribeToken(
  token: string,
  options?: { secret?: string; now?: number },
): UnsubscribeTokenPayload {
  if (typeof token !== "string" || !token.includes(".")) {
    throw Object.assign(new Error("INVALID_TOKEN"), { status: 400 });
  }
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw Object.assign(new Error("INVALID_TOKEN"), { status: 400 });
  }
  const [encoded, providedSig] = parts;
  const secret = resolveSecret(options?.secret);
  const expectedSig = hmacBase64Url(encoded, secret);

  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw Object.assign(new Error("INVALID_TOKEN"), { status: 400 });
  }

  let parsed: UnsubscribeTokenPayload;
  try {
    parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    throw Object.assign(new Error("INVALID_TOKEN"), { status: 400 });
  }

  if (
    !parsed ||
    typeof parsed.uid !== "string" ||
    !parsed.uid ||
    !["product_updates", "activity", "all"].includes(parsed.category) ||
    typeof parsed.exp !== "number"
  ) {
    throw Object.assign(new Error("INVALID_TOKEN"), { status: 400 });
  }

  const now = options?.now ?? Date.now();
  if (now > parsed.exp) {
    throw Object.assign(new Error("TOKEN_EXPIRED"), { status: 400 });
  }

  return parsed;
}

/**
 * Verifies a Resend (Svix) webhook signature.
 * Headers: `svix-id`, `svix-timestamp` (unix seconds), `svix-signature` (`v1,<base64> ...`).
 * Secret format: `whsec_<base64>` (or raw base64).
 */
export function verifyResendWebhookSignature(params: {
  rawBody: string;
  svixId?: string;
  svixTimestamp?: string;
  svixSignature?: string;
  secret: string;
  nowMs?: number;
  toleranceSec?: number;
}): boolean {
  const { rawBody, svixId, svixTimestamp, svixSignature, secret } = params;
  if (!svixId || !svixTimestamp || !svixSignature || !secret) {
    return false;
  }

  const tsSeconds = Number(svixTimestamp);
  if (!Number.isFinite(tsSeconds)) return false;

  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
  const tolerance = params.toleranceSec ?? 300;
  if (Math.abs(nowSec - tsSeconds) > tolerance) {
    return false;
  }

  const rawKey = secret.startsWith("whsec_") ? secret.slice("whsec_".length) : secret;
  let keyBytes: Buffer;
  try {
    keyBytes = Buffer.from(rawKey, "base64");
  } catch {
    return false;
  }
  if (keyBytes.length === 0) return false;

  const signedContent = `${svixId}.${svixTimestamp}.${rawBody}`;
  const expectedBase64 = crypto
    .createHmac("sha256", keyBytes)
    .update(signedContent, "utf8")
    .digest("base64");
  const expectedBuf = Buffer.from(expectedBase64, "utf8");

  const candidates = svixSignature.split(/\s+/);
  for (const candidate of candidates) {
    const [version, sig] = candidate.split(",");
    if (version !== "v1" || !sig) continue;
    const sigBuf = Buffer.from(sig, "utf8");
    if (sigBuf.length === expectedBuf.length && crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return true;
    }
  }
  return false;
}
