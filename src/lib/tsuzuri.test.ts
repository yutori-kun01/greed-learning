// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as schema from '@/db/schema';
import {
  addTagPlan,
  applyTsuzuriSync,
  claimMember,
  getTsuzuriLink,
  lookupPasscode,
  pairWithTsuzuri,
  parseSyncBody,
  passcodeHistory,
  tsuzuriPlanIdsForUser,
  unpairTsuzuri,
  type FetchLike,
} from './tsuzuri';
import { verifyBody, passcodeHash } from './tsuzuriProtocol';

const AUTH_SECRET = 'a'.repeat(40);
const SHARED = 'shared-key-'.padEnd(43, 'x');
const PAIRING = 'tzl1.' + Buffer.from(JSON.stringify({ u: 'https://mail.example.com', t: 't'.repeat(43) })).toString('base64url');

function freshDb() {
  const sqlite = new Database(':memory:');
  const dir = path.join(__dirname, '..', 'db', 'migrations');
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    for (const stmt of fs.readFileSync(path.join(dir, f), 'utf8').split('--> statement-breakpoint')) {
      if (stmt.trim()) sqlite.exec(stmt);
    }
  }
  const now = new Date().toISOString();
  sqlite.prepare(`INSERT OR IGNORE INTO siteSettings (id, siteName, updatedAt) VALUES ('1', 'test', ?)`).run(now);
  for (const id of ['u1', 'u2']) {
    sqlite.prepare(`INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 0, 0, 0)`).run(id, id, `${id}@example.test`);
  }
  sqlite.prepare(`INSERT INTO plans (id, name, createdAt) VALUES ('plan-basic', 'ベーシック', ?)`).run(now);
  return drizzle(sqlite, { schema });
}

/** A stand-in for tsuzuri-mail that checks signatures like the real one. */
function fakeTsuzuri(readers: Record<string, { contactId: string; tags: string[] }>) {
  const calls: string[] = [];
  const f: FetchLike = async (url, init) => {
    calls.push(url);
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (url.endsWith('/api/member-link/pair')) {
      const b = JSON.parse(init.body);
      return b.token === 't'.repeat(43) ? json({ ok: true, secret: SHARED }) : json({ ok: false, error: 'invalid' }, 403);
    }
    const ok = await verifyBody(SHARED, init.headers['x-tsuzuri-timestamp'], init.headers['x-tsuzuri-signature'], init.body, Math.floor(Date.now() / 1000));
    if (!ok) return json({ ok: false }, 401);
    if (url.endsWith('/tags')) return json({ ok: true, tags: ['member:basic', 'other'] });
    if (url.endsWith('/unpair')) return json({ ok: true });
    if (url.endsWith('/redeem')) {
      const { codeHash } = JSON.parse(init.body);
      for (const [code, r] of Object.entries(readers)) {
        if ((await passcodeHash(code)) === codeHash) return json({ ok: true, contactId: r.contactId, tags: r.tags, sources: ['講座の申し込み'] });
      }
      return json({ ok: false }, 404);
    }
    return json({}, 404);
  };
  return { f, calls };
}

let db: ReturnType<typeof freshDb>;
beforeEach(() => {
  db = freshDb();
});

describe('tsuzuri integration', () => {
  it('pairs with a valid code, stores the key encrypted, and rejects a bad one', async () => {
    const t = fakeTsuzuri({});
    expect((await pairWithTsuzuri(db, 'nonsense', 'https://learn.example.com', AUTH_SECRET, t.f)).ok).toBe(false);
    const r = await pairWithTsuzuri(db, PAIRING, 'https://learn.example.com', AUTH_SECRET, t.f);
    expect(r).toEqual({ ok: true, tags: ['member:basic', 'other'] });
    const link = await getTsuzuriLink(db, AUTH_SECRET);
    expect(link).toMatchObject({ url: 'https://mail.example.com', secret: SHARED });
    const raw = db.$client.prepare(`SELECT tsuzuriSecretEnc FROM siteSettings`).get() as { tsuzuriSecretEnc: string };
    expect(raw.tsuzuriSecretEnc).not.toContain(SHARED);
  });

  it('binds a passcode to one account only, and its tags open mapped plans', async () => {
    const t = fakeTsuzuri({ '6DFAE-6CDWG': { contactId: 'c1', tags: ['member:basic'] } });
    await pairWithTsuzuri(db, PAIRING, 'https://learn.example.com', AUTH_SECRET, t.f);
    await addTagPlan(db, 'member:basic', 'plan-basic');

    expect(await lookupPasscode(db, AUTH_SECRET, 'ZZZZZ-ZZZZZ', t.f)).toEqual({ ok: false, error: 'not-found' });
    const found = await lookupPasscode(db, AUTH_SECRET, '6dfae 6cdwg', t.f);
    expect(found).toMatchObject({ ok: true, contactId: 'c1', boundUserId: null });

    expect(await tsuzuriPlanIdsForUser(db, 'u1')).toEqual([]);
    expect(await claimMember(db, 'c1', 'u1')).toBe('claimed');
    expect(await claimMember(db, 'c1', 'u1')).toBe('already-mine');
    expect(await claimMember(db, 'c1', 'u2')).toBe('used');
    expect(await tsuzuriPlanIdsForUser(db, 'u1')).toEqual(['plan-basic']);
    expect(await tsuzuriPlanIdsForUser(db, 'u2')).toEqual([]);

    const history = await passcodeHistory(db, 'u1');
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ sources: ['講座の申し込み'], planNames: ['ベーシック'] });
    expect(history[0]!.redeemedAt).toBeTruthy();
  });

  it('closes courses when tsuzuri removes the tag or deletes the reader, keeping the account and history', async () => {
    const t = fakeTsuzuri({ '6DFAE-6CDWG': { contactId: 'c1', tags: ['member:basic'] } });
    await pairWithTsuzuri(db, PAIRING, 'https://learn.example.com', AUTH_SECRET, t.f);
    await addTagPlan(db, 'member:basic', 'plan-basic');
    await lookupPasscode(db, AUTH_SECRET, '6DFAE-6CDWG', t.f);
    await claimMember(db, 'c1', 'u1');

    await applyTsuzuriSync(db, [{ contactId: 'c1', deleted: false, tags: [] }]);
    expect(await tsuzuriPlanIdsForUser(db, 'u1')).toEqual([]);
    await applyTsuzuriSync(db, [{ contactId: 'c1', deleted: false, tags: ['member:basic'] }]);
    expect(await tsuzuriPlanIdsForUser(db, 'u1')).toEqual(['plan-basic']);
    await applyTsuzuriSync(db, [{ contactId: 'c1', deleted: true, tags: [] }]);
    expect(await tsuzuriPlanIdsForUser(db, 'u1')).toEqual([]);

    expect(db.$client.prepare(`SELECT count(*) AS n FROM user WHERE id = 'u1'`).get()).toEqual({ n: 1 });
    expect(await passcodeHistory(db, 'u1')).toHaveLength(1);
  });

  it('stops granting plans once unlinked, without deleting member rows', async () => {
    const t = fakeTsuzuri({ '6DFAE-6CDWG': { contactId: 'c1', tags: ['member:basic'] } });
    await pairWithTsuzuri(db, PAIRING, 'https://learn.example.com', AUTH_SECRET, t.f);
    await addTagPlan(db, 'member:basic', 'plan-basic');
    await lookupPasscode(db, AUTH_SECRET, '6DFAE-6CDWG', t.f);
    await claimMember(db, 'c1', 'u1');
    await unpairTsuzuri(db, AUTH_SECRET, t.f);
    expect(t.calls.at(-1)).toBe('https://mail.example.com/api/member-link/unpair');
    expect(await tsuzuriPlanIdsForUser(db, 'u1')).toEqual([]);
    expect(await passcodeHistory(db, 'u1')).toHaveLength(1);
    expect(await lookupPasscode(db, AUTH_SECRET, '6DFAE-6CDWG', t.f)).toEqual({ ok: false, error: 'not-linked' });
  });

  it('validates sync bodies', () => {
    expect(parseSyncBody({ members: [{ contactId: 'c1', deleted: false, tags: ['a', 1] }] })).toEqual([{ contactId: 'c1', deleted: false, tags: ['a'] }]);
    expect(parseSyncBody({ members: [{ contactId: 1 }] })).toBeNull();
    expect(parseSyncBody(null)).toBeNull();
  });
});
