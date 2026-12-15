import 'server-only';

import { eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { rateLimit } from '@/db/schema';

/**
 * Counts one attempt under `key` and reports whether it is still within
 * `max` per window. A fixed window that starts at the first attempt.
 *
 * Stored in D1 (the table Better Auth's own limiter uses) because Worker
 * isolates share no memory. Used for the signup passcode, the support form
 * and member uploads: anything a visitor can repeat that costs the operator
 * something (guesses, mail quota, storage).
 */
export async function withinAttemptLimit(key: string, max: number, windowMs: number): Promise<boolean> {
  const db = getDb(process.env.DB as unknown as D1Database);
  const now = Date.now();
  const rows = await db.select().from(rateLimit).where(eq(rateLimit.key, key)).limit(1);
  const row = rows[0];

  if (!row || now - row.lastRequest > windowMs) {
    if (row) {
      await db.update(rateLimit).set({ count: 1, lastRequest: now }).where(eq(rateLimit.id, row.id));
    } else {
      await db.insert(rateLimit).values({ id: crypto.randomUUID(), key, count: 1, lastRequest: now });
    }
    return true;
  }

  if (row.count >= max) return false;
  await db.update(rateLimit).set({ count: row.count + 1 }).where(eq(rateLimit.id, row.id));
  return true;
}
