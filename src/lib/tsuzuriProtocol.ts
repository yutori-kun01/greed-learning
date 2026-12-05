/**
 * The wire format shared with tsuzuri-mail (packages/core/src/integration/
 * member-link.ts there). Both sides must compute these byte-for-byte alike,
 * so any change here needs the same change in tsuzuri-mail.
 *
 * Pure Web Crypto, so the same code runs in the Worker and in tests.
 */

const encoder = new TextEncoder();

export const SIGNATURE_HEADER = 'x-tsuzuri-signature';
export const TIMESTAMP_HEADER = 'x-tsuzuri-timestamp';
/** Accepted clock skew / replay window, in seconds. */
export const SIGNATURE_MAX_SKEW_SECONDS = 300;

function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(value: string): Promise<string> {
  return toHex(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(await crypto.subtle.sign('HMAC', key, encoder.encode(message)));
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Folds the ways a reader might type a passcode (lower case, spaces, the
 * hyphen, O for 0, I/L for 1) onto one form. tsuzuri passcodes use Crockford
 * Base32, which has no I, L, O or U.
 */
export function normalizePasscode(input: string): string {
  return input.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
}

/** Whether the input could be a tsuzuri member passcode (10 Base32 characters). */
export function looksLikeMemberPasscode(input: string): boolean {
  return /^[0-9A-HJKMNP-TV-Z]{10}$/.test(normalizePasscode(input));
}

/** The only form of a passcode that is sent to or stored by either side. */
export function passcodeHash(code: string): Promise<string> {
  return sha256Hex(normalizePasscode(code));
}

export function signBody(secret: string, timestamp: number, body: string): Promise<string> {
  return hmacHex(secret, `${timestamp}.${body}`);
}

export async function verifyBody(
  secret: string,
  timestampRaw: string | null | undefined,
  signature: string | null | undefined,
  body: string,
  nowSeconds: number
): Promise<boolean> {
  if (!secret || !timestampRaw || !signature) return false;
  const ts = Number(timestampRaw);
  if (!Number.isInteger(ts) || Math.abs(nowSeconds - ts) > SIGNATURE_MAX_SKEW_SECONDS) return false;
  return timingSafeEqual(await signBody(secret, ts, body), signature);
}

export async function signedHeaders(secret: string, body: string, nowSeconds: number): Promise<Record<string, string>> {
  return {
    'content-type': 'application/json',
    [TIMESTAMP_HEADER]: String(nowSeconds),
    [SIGNATURE_HEADER]: await signBody(secret, nowSeconds, body),
  };
}

export type PairingCode = { url: string; token: string };

const PAIRING_PREFIX = 'tzl1.';

function base64UrlDecode(value: string): string {
  const b64 = value.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((value.length + 3) % 4);
  const bin = atob(b64);
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

/** Reads the pairing code issued in tsuzuri-mail's 会員サイト連携 screen. */
export function decodePairingCode(code: string): PairingCode | null {
  const trimmed = code.trim();
  if (!trimmed.startsWith(PAIRING_PREFIX)) return null;
  try {
    const v = JSON.parse(base64UrlDecode(trimmed.slice(PAIRING_PREFIX.length))) as { u?: unknown; t?: unknown };
    if (typeof v.u !== 'string' || typeof v.t !== 'string' || !/^https:\/\//.test(v.u) || v.t.length < 20) return null;
    return { url: v.u.replace(/\/$/, ''), token: v.t };
  } catch {
    return null;
  }
}

/** Parses a JSON string[] column, tolerating bad data. */
export function parseStringList(raw: string | null | undefined): string[] {
  try {
    const v = JSON.parse(raw ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
