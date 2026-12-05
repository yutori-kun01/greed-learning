import { eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { rateLimit } from '@/db/schema';

const MAX_ATTEMPTS = 10;
const WINDOW_MS = 15 * 60 * 1000;

const db = () => getDb(process.env.DB as unknown as D1Database);

/**
 * Counts a passcode attempt under `key` and reports whether it is still
 * within the limit (10 per 15 minutes). Stored in D1 (the same table Better
 * Auth's limiter uses) because Worker isolates share no memory.
 *
 * Lives outside the 'use server' action files on purpose: anything exported
 * from those becomes callable from the browser.
 */
export async function withinAttemptLimit(key: string): Promise<boolean> {
  const now = Date.now();
  const rows = await db().select().from(rateLimit).where(eq(rateLimit.key, key)).limit(1);
  const row = rows[0];

  if (!row || now - row.lastRequest > WINDOW_MS) {
    if (row) {
      await db().update(rateLimit).set({ count: 1, lastRequest: now }).where(eq(rateLimit.id, row.id));
    } else {
      await db().insert(rateLimit).values({ id: crypto.randomUUID(), key, count: 1, lastRequest: now });
    }
    return true;
  }

  if (row.count >= MAX_ATTEMPTS) return false;
  await db().update(rateLimit).set({ count: row.count + 1 }).where(eq(rateLimit.id, row.id));
  return true;
}
