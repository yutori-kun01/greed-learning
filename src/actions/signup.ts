'use server';

import { cookies, headers } from 'next/headers';
import { getDb } from '@/db';
import { withinAttemptLimit } from '@/lib/attemptLimit';
import { getSiteSettingsQuery } from '@/lib/queries';
import { lookupPasscode } from '@/lib/tsuzuri';
import { looksLikeMemberPasscode } from '@/lib/tsuzuriProtocol';
import { TSUZURI_CONTACT_COOKIE, tsuzuriPassSubject } from '@/lib/tsuzuriSignup';
import { verifyTurnstile } from '@/lib/turnstile';
import {
  SIGNUP_PASS_COOKIE,
  SIGNUP_PASS_TTL_SECONDS,
  issueSignupPass,
  passcodeMatches,
} from '@/lib/signupPass';

export type PasscodeResult = { ok: true } | { ok: false; error: string };

const db = () => getDb(process.env.DB as unknown as D1Database);

async function setPassCookie(name: string, value: string) {
  (await cookies()).set(name, value, {
    httpOnly: true,
    secure: process.env.NODE_ENV !== 'development',
    sameSite: 'lax',
    path: '/',
    maxAge: SIGNUP_PASS_TTL_SECONDS,
  });
}

/**
 * Checks the signup passcode and, when it matches, hands the browser a
 * short-lived signed pass that the user create hook requires.
 *
 * Two kinds of passcode are accepted: the shared site passcode (サイト設定),
 * and — when tsuzuri-mail is linked — a reader's own member passcode, which
 * binds that reader to the account being created.
 */
export async function enterSignupPasscode(passcode: string, turnstileToken: string | null): Promise<PasscodeResult> {
  const settings = await getSiteSettingsQuery();
  const configured = settings?.signupPasscode;
  const tsuzuriLinked = Boolean(settings?.tsuzuriLinkedAt);
  if (!configured && !tsuzuriLinked) {
    return { ok: false, error: '現在、新規登録は受け付けていません。' };
  }

  const reqHeaders = await headers();
  const ip = reqHeaders.get('cf-connecting-ip') ?? reqHeaders.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';

  if (!(await verifyTurnstile(turnstileToken, ip))) {
    return { ok: false, error: 'ボット対策の確認に失敗しました。チェックをやり直してください。' };
  }
  if (!(await withinAttemptLimit(`signup-passcode:${ip}`))) {
    return { ok: false, error: '試行回数が多すぎます。15分ほど待ってから再度お試しください。' };
  }
  const secret = process.env.BETTER_AUTH_SECRET ?? '';

  if (passcode && configured && (await passcodeMatches(passcode, configured))) {
    await setPassCookie(SIGNUP_PASS_COOKIE, await issueSignupPass(secret, configured));
    return { ok: true };
  }

  if (passcode && tsuzuriLinked && looksLikeMemberPasscode(passcode)) {
    const found = await lookupPasscode(db(), secret, passcode);
    if (found.ok) {
      if (found.boundUserId) {
        return { ok: false, error: 'このパスコードはすでにアカウント登録に使われています。そのアカウントでログインしてください。' };
      }
      await setPassCookie(SIGNUP_PASS_COOKIE, await issueSignupPass(secret, tsuzuriPassSubject(found.contactId)));
      await setPassCookie(TSUZURI_CONTACT_COOKIE, found.contactId);
      return { ok: true };
    }
    if (found.error === 'unreachable') {
      return { ok: false, error: 'パスコードを確認できませんでした。時間をおいて再度お試しください。' };
    }
  }

  return { ok: false, error: 'パスコードが正しくありません。' };
}
