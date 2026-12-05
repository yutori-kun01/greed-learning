/**
 * tsuzuri-mail integration.
 *
 * Off until an admin pastes a pairing code from tsuzuri-mail into サイト設定;
 * a site without tsuzuri-mail keeps working exactly as before (Resend, the
 * shared signup passcode, plans).
 *
 * - Pairing: the code carries tsuzuri's URL and a one-time token. We trade the
 *   token for a shared key, so only someone who is admin on both sides can link.
 * - Passcodes: tsuzuri mails each reader their own passcode. Entering it here
 *   asks tsuzuri who the reader is (contact id, tags, form names) and binds that
 *   reader to the account. A passcode binds to one account, once.
 * - Access: a member holds every plan mapped (tsuzuriTagPlans) to a tag their
 *   tsuzuri reader currently has. tsuzuri pushes tag changes every minute, so
 *   removing the tag there closes the courses here. Nothing is deleted.
 *
 * Only the contact id, tag names and form names cross over — never the email.
 * Functions take the drizzle db so they can be tested on a real SQLite file.
 */
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { plans, siteSettings, tsuzuriMembers, tsuzuriTagPlans } from '@/db/schema';
import { openSecret, sealSecret } from '@/lib/secretBox';
import { decodePairingCode, parseStringList, passcodeHash, signedHeaders } from '@/lib/tsuzuriProtocol';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export type FetchLike = (input: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<Response>;

export type TsuzuriLink = { url: string; secret: string; linkedAt: string };

const nowIso = () => new Date().toISOString();
const nowSeconds = () => Math.floor(Date.now() / 1000);

export async function getTsuzuriLink(db: Db, authSecret: string): Promise<TsuzuriLink | null> {
  const rows = await db
    .select({ url: siteSettings.tsuzuriUrl, enc: siteSettings.tsuzuriSecretEnc, linkedAt: siteSettings.tsuzuriLinkedAt })
    .from(siteSettings)
    .where(eq(siteSettings.id, '1'))
    .limit(1);
  const row = rows[0];
  if (!row?.url || !row.enc || !row.linkedAt) return null;
  const secret = await openSecret(row.enc, authSecret);
  return secret ? { url: row.url, secret, linkedAt: row.linkedAt } : null;
}

async function postSigned(link: Pick<TsuzuriLink, 'url' | 'secret'>, path: string, payload: unknown, fetchImpl: FetchLike) {
  const body = JSON.stringify(payload);
  const res = await fetchImpl(`${link.url}${path}`, {
    method: 'POST',
    headers: await signedHeaders(link.secret, body, nowSeconds()),
    body,
    signal: AbortSignal.timeout(10_000),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, ok: res.ok, json };
}

export type PairResult = { ok: true; tags: string[] } | { ok: false; error: string };

/** Trades a pairing code for the shared key and stores it (encrypted). */
export async function pairWithTsuzuri(db: Db, code: string, siteUrl: string, authSecret: string, fetchImpl: FetchLike = fetch): Promise<PairResult> {
  const pairing = decodePairingCode(code);
  if (!pairing) return { ok: false, error: '連携コードの形式が正しくありません。tsuzuri-mail の「会員サイト連携」で発行したコードを貼り付けてください。' };

  let secret: string;
  try {
    const res = await fetchImpl(`${pairing.url}/api/member-link/pair`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: pairing.token, siteUrl }),
      signal: AbortSignal.timeout(10_000),
    });
    const json = (await res.json().catch(() => ({}))) as { secret?: unknown; error?: unknown };
    if (!res.ok || typeof json.secret !== 'string') {
      return {
        ok: false,
        error: json.error === 'expired'
          ? '連携コードの期限が切れています。tsuzuri-mail で発行し直してください。'
          : '連携コードが使えませんでした（使用済みか、発行し直されています）。tsuzuri-mail で発行し直してください。',
      };
    }
    secret = json.secret;
  } catch {
    return { ok: false, error: `tsuzuri-mail（${pairing.url}）に接続できませんでした。` };
  }

  await db.update(siteSettings)
    .set({ tsuzuriUrl: pairing.url, tsuzuriSecretEnc: await sealSecret(secret, authSecret), tsuzuriLinkedAt: nowIso(), updatedAt: nowIso() })
    .where(eq(siteSettings.id, '1'));

  // Confirms the key works both ways and returns the tag list for the mapping UI.
  const tags = await fetchTsuzuriTags({ url: pairing.url, secret }, fetchImpl);
  return { ok: true, tags: tags ?? [] };
}

/** Unlinks here, and tells tsuzuri (best effort). Member rows are kept. */
export async function unpairTsuzuri(db: Db, authSecret: string, fetchImpl: FetchLike = fetch): Promise<void> {
  const link = await getTsuzuriLink(db, authSecret);
  if (link) await postSigned(link, '/api/member-link/unpair', {}, fetchImpl).catch(() => undefined);
  await db.update(siteSettings)
    .set({ tsuzuriUrl: null, tsuzuriSecretEnc: null, tsuzuriLinkedAt: null, updatedAt: nowIso() })
    .where(eq(siteSettings.id, '1'));
}

export async function fetchTsuzuriTags(link: Pick<TsuzuriLink, 'url' | 'secret'>, fetchImpl: FetchLike = fetch): Promise<string[] | null> {
  try {
    const r = await postSigned(link, '/api/member-link/tags', {}, fetchImpl);
    return r.ok && Array.isArray(r.json.tags) ? (r.json.tags as unknown[]).filter((t): t is string => typeof t === 'string') : null;
  } catch {
    return null;
  }
}

export type PasscodeLookup =
  | { ok: true; contactId: string; tags: string[]; sources: string[]; boundUserId: string | null }
  | { ok: false; error: 'not-linked' | 'not-found' | 'unreachable' };

/** Asks tsuzuri whose passcode this is. Does not bind anything. */
export async function lookupPasscode(db: Db, authSecret: string, code: string, fetchImpl: FetchLike = fetch): Promise<PasscodeLookup> {
  const link = await getTsuzuriLink(db, authSecret);
  if (!link) return { ok: false, error: 'not-linked' };
  let r;
  try {
    r = await postSigned(link, '/api/member-link/redeem', { codeHash: await passcodeHash(code) }, fetchImpl);
  } catch {
    return { ok: false, error: 'unreachable' };
  }
  if (r.status === 404) return { ok: false, error: 'not-found' };
  if (!r.ok || typeof r.json.contactId !== 'string') return { ok: false, error: 'unreachable' };
  const contactId = r.json.contactId;
  const tags = Array.isArray(r.json.tags) ? (r.json.tags as unknown[]).filter((t): t is string => typeof t === 'string') : [];
  const sources = Array.isArray(r.json.sources) ? (r.json.sources as unknown[]).filter((t): t is string => typeof t === 'string') : [];

  // Keep what tsuzuri told us, without touching who it is bound to.
  await db.insert(tsuzuriMembers)
    .values({ contactId, tags: JSON.stringify(tags), sources: JSON.stringify(sources), deleted: false, updatedAt: nowIso() })
    .onConflictDoUpdate({
      target: tsuzuriMembers.contactId,
      set: { tags: JSON.stringify(tags), sources: JSON.stringify(sources), deleted: false, updatedAt: nowIso() },
    });
  const bound = await db.select({ userId: tsuzuriMembers.userId }).from(tsuzuriMembers).where(eq(tsuzuriMembers.contactId, contactId)).limit(1);
  return { ok: true, contactId, tags, sources, boundUserId: bound[0]?.userId ?? null };
}

export type ClaimResult = 'claimed' | 'already-mine' | 'used';

/** Binds a looked-up reader to an account. A reader binds to one account only. */
export async function claimMember(db: Db, contactId: string, userId: string): Promise<ClaimResult> {
  const before = await db.select({ userId: tsuzuriMembers.userId }).from(tsuzuriMembers).where(eq(tsuzuriMembers.contactId, contactId)).limit(1);
  if (before[0]?.userId === userId) return 'already-mine';
  await db.update(tsuzuriMembers)
    .set({ userId, redeemedAt: nowIso(), updatedAt: nowIso() })
    .where(and(eq(tsuzuriMembers.contactId, contactId), isNull(tsuzuriMembers.userId)));
  const rows = await db.select({ userId: tsuzuriMembers.userId }).from(tsuzuriMembers).where(eq(tsuzuriMembers.contactId, contactId)).limit(1);
  if (rows[0]?.userId !== userId) return 'used';
  return 'claimed';
}

export type SyncMember = { contactId: string; deleted: boolean; tags: string[] };

/** Parses and validates the body tsuzuri pushes to /api/integrations/tsuzuri/sync. */
export function parseSyncBody(raw: unknown): SyncMember[] | null {
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as { members?: unknown }).members)) return null;
  const out: SyncMember[] = [];
  for (const m of (raw as { members: unknown[] }).members) {
    if (!m || typeof m !== 'object') return null;
    const { contactId, deleted, tags } = m as Record<string, unknown>;
    if (typeof contactId !== 'string' || contactId.length > 64 || typeof deleted !== 'boolean' || !Array.isArray(tags)) return null;
    out.push({ contactId, deleted, tags: tags.filter((t): t is string => typeof t === 'string').slice(0, 200) });
  }
  return out.length <= 500 ? out : null;
}

/** Applies tag changes from tsuzuri. Unknown readers are recorded for a later redeem. */
export async function applyTsuzuriSync(db: Db, members: SyncMember[]): Promise<number> {
  for (const m of members) {
    const tags = JSON.stringify(m.deleted ? [] : m.tags);
    await db.insert(tsuzuriMembers)
      .values({ contactId: m.contactId, tags, deleted: m.deleted, updatedAt: nowIso() })
      .onConflictDoUpdate({ target: tsuzuriMembers.contactId, set: { tags, deleted: m.deleted, updatedAt: nowIso() } });
  }
  return members.length;
}

/** Plans a member holds through tsuzuri tags. Empty when not linked. */
export async function tsuzuriPlanIdsForUser(db: Db, userId: string): Promise<string[]> {
  const rows: { tags: string; linkedAt: string | null }[] = await db
    .select({ tags: tsuzuriMembers.tags, linkedAt: siteSettings.tsuzuriLinkedAt })
    .from(tsuzuriMembers)
    .innerJoin(siteSettings, eq(siteSettings.id, '1'))
    .where(and(eq(tsuzuriMembers.userId, userId), eq(tsuzuriMembers.deleted, false)));
  if (rows.length === 0 || !rows[0]?.linkedAt) return [];
  const tags = [...new Set(rows.flatMap((r) => parseStringList(r.tags)))];
  if (tags.length === 0) return [];
  const mapped: { planId: string }[] = await db.select({ planId: tsuzuriTagPlans.planId }).from(tsuzuriTagPlans).where(inArray(tsuzuriTagPlans.tag, tags));
  return [...new Set(mapped.map((m) => m.planId))];
}

export type TagPlanRow = { id: string; tag: string; planId: string; planName: string };

export async function listTagPlans(db: Db): Promise<TagPlanRow[]> {
  return db
    .select({ id: tsuzuriTagPlans.id, tag: tsuzuriTagPlans.tag, planId: tsuzuriTagPlans.planId, planName: plans.name })
    .from(tsuzuriTagPlans)
    .innerJoin(plans, eq(plans.id, tsuzuriTagPlans.planId))
    .orderBy(tsuzuriTagPlans.tag);
}

export async function addTagPlan(db: Db, tag: string, planId: string): Promise<void> {
  await db.insert(tsuzuriTagPlans)
    .values({ id: crypto.randomUUID(), tag: tag.trim(), planId, createdAt: nowIso() })
    .onConflictDoNothing();
}

export async function removeTagPlan(db: Db, id: string): Promise<void> {
  await db.delete(tsuzuriTagPlans).where(eq(tsuzuriTagPlans.id, id));
}

export type PasscodeHistoryEntry = {
  contactId: string;
  sources: string[];
  tags: string[];
  deleted: boolean;
  redeemedAt: string | null;
  /** Plans these tags open right now. */
  planNames: string[];
};

/** Which passcodes an account has used and what each currently opens. */
export async function passcodeHistory(db: Db, userId: string): Promise<PasscodeHistoryEntry[]> {
  const rows: { contactId: string; sources: string; tags: string; deleted: boolean; redeemedAt: string | null }[] = await db
    .select({ contactId: tsuzuriMembers.contactId, sources: tsuzuriMembers.sources, tags: tsuzuriMembers.tags, deleted: tsuzuriMembers.deleted, redeemedAt: tsuzuriMembers.redeemedAt })
    .from(tsuzuriMembers)
    .where(eq(tsuzuriMembers.userId, userId))
    .orderBy(sql`${tsuzuriMembers.redeemedAt} DESC`);
  if (rows.length === 0) return [];
  const mappings = await listTagPlans(db);
  return rows.map((r) => {
    const tags = r.deleted ? [] : parseStringList(r.tags);
    const planNames = [...new Set(mappings.filter((m) => tags.includes(m.tag)).map((m) => m.planName))];
    return { contactId: r.contactId, sources: parseStringList(r.sources), tags, deleted: r.deleted, redeemedAt: r.redeemedAt, planNames };
  });
}
