'use server';

import { cookies, headers } from 'next/headers';
import { getSiteSettingsQuery } from '@/lib/queries';
import { verifyTurnstile } from '@/lib/turnstile';
import { withinAttemptLimit } from '@/lib/attemptLimit';
import {
  SIGNUP_PASS_COOKIE,
  SIGNUP_PASS_TTL_SECONDS,
  issueSignupPass,
  passcodeMatches,
} from '@/lib/signupPass';

const MAX_ATTEMPTS = 10;
const WINDOW_MS = 15 * 60 * 1000;

export type PasscodeResult = { ok: true } | { ok: false; error: string };

/**
 * Checks the signup passcode and, when it matches, hands the browser a
 * short-lived signed pass that the user create hook requires.
 */
export async function enterSignupPasscode(passcode: string, turnstileToken: string | null): Promise<PasscodeResult> {
  const settings = await getSiteSettingsQuery();
  const configured = settings?.signupPasscode;
  if (!configured) {
    return { ok: false, error: '現在、新規登録は受け付けていません。' };
  }

  const reqHeaders = await headers();
  const ip = reqHeaders.get('cf-connecting-ip') ?? reqHeaders.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';

  if (!(await verifyTurnstile(turnstileToken, ip))) {
    return { ok: false, error: 'ボット対策の確認に失敗しました。チェックをやり直してください。' };
  }
  if (!(await withinAttemptLimit(`signup-passcode:${ip}`, MAX_ATTEMPTS, WINDOW_MS))) {
    return { ok: false, error: '試行回数が多すぎます。15分ほど待ってから再度お試しください。' };
  }
  if (!passcode || !(await passcodeMatches(passcode, configured))) {
    return { ok: false, error: 'パスコードが正しくありません。' };
  }

  const pass = await issueSignupPass(process.env.BETTER_AUTH_SECRET ?? '', configured);
  (await cookies()).set(SIGNUP_PASS_COOKIE, pass, {
    httpOnly: true,
    secure: process.env.NODE_ENV !== 'development',
    sameSite: 'lax',
    path: '/',
    maxAge: SIGNUP_PASS_TTL_SECONDS,
  });
  return { ok: true };
}
