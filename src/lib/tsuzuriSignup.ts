/**
 * Signing up with a tsuzuri-mail member passcode.
 *
 * The passcode screen looks the passcode up in tsuzuri, then hands out the
 * same short-lived signup pass as the site passcode does — but bound to the
 * tsuzuri reader (contact id) instead of the site passcode. The user create
 * hook checks the pass again and, once the account exists, binds the reader
 * to it (src/lib/tsuzuri.ts claimMember).
 */
import { verifySignupPass } from '@/lib/signupPass';

export const TSUZURI_CONTACT_COOKIE = 'tsuzuri_contact';

/** What the signup pass is bound to for a tsuzuri reader. */
export function tsuzuriPassSubject(contactId: string): string {
  return `tsuzuri:${contactId}`;
}

/** The tsuzuri reader this browser proved a passcode for, or null. */
export async function tsuzuriSignupContact(
  passToken: string | null | undefined,
  contactId: string | null | undefined,
  secret: string
): Promise<string | null> {
  if (!passToken || !contactId) return null;
  return (await verifySignupPass(passToken, secret, tsuzuriPassSubject(contactId))) ? contactId : null;
}
