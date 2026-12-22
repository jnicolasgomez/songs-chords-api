import type { Band } from "../bands/types/types.ts";
import type { Store } from "../songs/types/types.ts";
import type { UserProfile } from "../users/components/controller.ts";
import {
  getEffectiveNotifications,
  normalizeLocale,
  type Audience,
  type CampaignCategory,
  type EmailLocale,
} from "./types.ts";

export interface AuthUserRecord {
  uid: string;
  email?: string;
  displayName?: string;
  disabled?: boolean;
  metadata?: {
    creationTime?: string;
    lastSignInTime?: string;
    lastRefreshTime?: string | null;
  };
}

export interface AuthClient {
  getUser(uid: string): Promise<AuthUserRecord>;
  getUserByEmail(email: string): Promise<AuthUserRecord>;
  listUsers(
    maxResults?: number,
    pageToken?: string,
  ): Promise<{ users: AuthUserRecord[]; pageToken?: string }>;
}

export interface ResolvedRecipient {
  uid: string;
  email: string;
  displayName?: string;
  locale: EmailLocale;
}

export interface AudienceResolution {
  recipients: ResolvedRecipient[];
  targeted: number;
  skipped: number;
}

export interface AudienceResolverDeps {
  auth: AuthClient;
  store: Store<UserProfile>;
  usersTable?: string;
  getBandById?: (bandId: string) => Promise<Band | null>;
  nowMs?: number;
}

async function listAllAuthUsers(auth: AuthClient): Promise<AuthUserRecord[]> {
  const all: AuthUserRecord[] = [];
  let pageToken: string | undefined = undefined;
  do {
    const page = await auth.listUsers(1000, pageToken);
    all.push(...page.users);
    pageToken = page.pageToken;
  } while (pageToken);
  return all;
}

function isActiveWithinDays(
  user: AuthUserRecord,
  profile: UserProfile | undefined,
  days: number,
  nowMs: number,
): boolean {
  const cutoffMs = nowMs - days * 86400000;

  if (user.metadata?.lastRefreshTime) {
    const refreshMs = Date.parse(user.metadata.lastRefreshTime);
    if (Number.isFinite(refreshMs) && refreshMs >= cutoffMs) return true;
  }
  if (user.metadata?.lastSignInTime) {
    const signInMs = Date.parse(user.metadata.lastSignInTime);
    if (Number.isFinite(signInMs) && signInMs >= cutoffMs) return true;
  }
  if (profile?.lastPracticedDate) {
    const practicedMs = Date.parse(`${profile.lastPracticedDate}T23:59:59Z`);
    if (Number.isFinite(practicedMs) && practicedMs >= cutoffMs) return true;
  }
  if (profile?.updated_at && profile.updated_at >= cutoffMs) {
    return true;
  }
  return false;
}

function matchesSegment(
  audience: Extract<Audience, { type: "segment" }>,
  user: AuthUserRecord,
  profile: UserProfile | undefined,
  nowMs: number,
): boolean {
  if (audience.roles && audience.roles.length > 0) {
    const userRoles = profile?.roles ?? [];
    if (!audience.roles.some((r) => userRoles.includes(r))) {
      return false;
    }
  }

  if (audience.locale) {
    const userLocale = normalizeLocale(profile?.locale, "es");
    if (userLocale !== audience.locale) {
      return false;
    }
  }

  if (audience.signedUpAfter) {
    const minMs = Date.parse(audience.signedUpAfter);
    const createdMs = user.metadata?.creationTime
      ? Date.parse(user.metadata.creationTime)
      : NaN;
    if (Number.isFinite(minMs)) {
      if (!Number.isFinite(createdMs) || createdMs < minMs) {
        return false;
      }
    }
  }

  if (audience.activeWithinDays) {
    if (!isActiveWithinDays(user, profile, audience.activeWithinDays, nowMs)) {
      return false;
    }
  }

  return true;
}

function isEligibleForCategory(
  user: AuthUserRecord,
  profile: UserProfile | undefined,
  category: CampaignCategory,
): boolean {
  if (!user.email || !user.email.trim()) return false;
  if (user.disabled) return false;
  if (profile?.emailSuppressed) return false;

  if (category === "product_updates") {
    const prefs = getEffectiveNotifications(profile?.notifications);
    if (!prefs.product_updates) return false;
  }

  return true;
}

export async function resolveAudience(
  audience: Audience,
  category: CampaignCategory,
  deps: AudienceResolverDeps,
): Promise<AudienceResolution> {
  const usersTable = deps.usersTable || process.env.USERS_TABLE_NAME || "users";
  const nowMs = deps.nowMs ?? Date.now();

  let candidateUsers: AuthUserRecord[] = [];
  let preSkipped = 0;
  const profileMap = new Map<string, UserProfile>();

  if (audience.type === "uids") {
    const uniqueUids = [...new Set(audience.uids.map((u) => u.trim()).filter(Boolean))];
    for (const uid of uniqueUids) {
      try {
        const u = await deps.auth.getUser(uid);
        candidateUsers.push(u);
      } catch {
        preSkipped++;
      }
    }
    if (candidateUsers.length > 0) {
      const profiles = await deps.store.byIdsArray(
        usersTable,
        candidateUsers.map((u) => u.uid),
      );
      for (const p of profiles) {
        if (p?.uid) profileMap.set(p.uid, p);
      }
    }
  } else if (audience.type === "emails") {
    const uniqueEmails = [
      ...new Set(audience.emails.map((e) => e.trim().toLowerCase()).filter(Boolean)),
    ];
    const seenUids = new Set<string>();
    for (const email of uniqueEmails) {
      try {
        const u = await deps.auth.getUserByEmail(email);
        if (!seenUids.has(u.uid)) {
          seenUids.add(u.uid);
          candidateUsers.push(u);
        }
      } catch {
        preSkipped++;
      }
    }
    if (candidateUsers.length > 0) {
      const profiles = await deps.store.byIdsArray(
        usersTable,
        candidateUsers.map((u) => u.uid),
      );
      for (const p of profiles) {
        if (p?.uid) profileMap.set(p.uid, p);
      }
    }
  } else if (audience.type === "segment" && audience.bandId) {
    if (!deps.getBandById) {
      throw new Error("Band resolver is not configured");
    }
    const band = await deps.getBandById(audience.bandId);
    const memberUids = [...new Set(band?.members ?? [])];
    if (memberUids.length === 0) {
      return { recipients: [], targeted: 0, skipped: 0 };
    }
    for (const uid of memberUids) {
      try {
        const u = await deps.auth.getUser(uid);
        candidateUsers.push(u);
      } catch {
        preSkipped++;
      }
    }
    if (candidateUsers.length > 0) {
      const profiles = await deps.store.byIdsArray(
        usersTable,
        candidateUsers.map((u) => u.uid),
      );
      for (const p of profiles) {
        if (p?.uid) profileMap.set(p.uid, p);
      }
    }
  } else {
    const [allAuthUsers, allProfiles] = await Promise.all([
      listAllAuthUsers(deps.auth),
      deps.store.list(usersTable),
    ]);
    candidateUsers = allAuthUsers;
    for (const p of allProfiles) {
      const key = p.uid || p.id;
      if (key) profileMap.set(key, p);
    }
  }

  const recipients: ResolvedRecipient[] = [];
  let skipped = preSkipped;

  for (const user of candidateUsers) {
    const profile = profileMap.get(user.uid);

    if (audience.type === "segment" && !matchesSegment(audience, user, profile, nowMs)) {
      continue;
    }

    if (!isEligibleForCategory(user, profile, category)) {
      skipped++;
      continue;
    }

    recipients.push({
      uid: user.uid,
      email: user.email!.trim(),
      displayName: user.displayName,
      locale: normalizeLocale(profile?.locale, "es"),
    });
  }

  return {
    recipients,
    targeted: recipients.length,
    skipped,
  };
}
