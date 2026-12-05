import { NextResponse } from 'next/server';
import { getDb } from '@/db';
import { applyTsuzuriSync, getTsuzuriLink, parseSyncBody } from '@/lib/tsuzuri';
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verifyBody } from '@/lib/tsuzuriProtocol';

/**
 * tsuzuri-mail pushes readers' tag changes here every minute, signed with the
 * key exchanged at pairing. The tags decide which plans those members hold
 * (src/lib/tsuzuri.ts), so a removed tag closes the courses on the next
 * page load. Nothing is ever deleted here.
 */
export async function POST(request: Request) {
  const db = getDb(process.env.DB as unknown as D1Database);
  const link = await getTsuzuriLink(db, process.env.BETTER_AUTH_SECRET ?? '');
  if (!link) return NextResponse.json({ ok: false }, { status: 401 });

  const raw = await request.text();
  if (raw.length > 512 * 1024) return NextResponse.json({ ok: false }, { status: 413 });
  const ok = await verifyBody(
    link.secret,
    request.headers.get(TIMESTAMP_HEADER),
    request.headers.get(SIGNATURE_HEADER),
    raw,
    Math.floor(Date.now() / 1000)
  );
  if (!ok) return NextResponse.json({ ok: false }, { status: 401 });

  let members;
  try {
    members = parseSyncBody(JSON.parse(raw));
  } catch {
    members = null;
  }
  if (!members) return NextResponse.json({ ok: false, error: 'invalid' }, { status: 400 });

  const applied = await applyTsuzuriSync(db, members);
  console.log(JSON.stringify({ msg: 'tsuzuri.sync', applied }));
  return NextResponse.json({ ok: true, applied });
}
