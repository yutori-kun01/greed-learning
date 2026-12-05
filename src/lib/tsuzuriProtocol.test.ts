import { describe, expect, it } from 'vitest';
import {
  decodePairingCode,
  looksLikeMemberPasscode,
  normalizePasscode,
  parseStringList,
  passcodeHash,
  signBody,
  verifyBody,
} from './tsuzuriProtocol';

// Values produced by tsuzuri-mail's own implementation
// (packages/core/src/integration/member-link.ts), so a drift on either side fails here.
const TSUZURI = {
  code: '6DFAE-6CDWG',
  hash: '5c90ebb451b1ab7b77e8d370d8ccbd4d4bd5cc61d3a5109bf4dd2b3e9e0fa1a3',
  sig: 'c9984b273305bf1b6776be5657466addd7f1cbc744904cd57fff8551ad41d632',
  pairing: 'tzl1.eyJ1IjoiaHR0cHM6Ly9tYWlsLmV4YW1wbGUuY29tIiwidCI6Inh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHgifQ',
};

describe('tsuzuri protocol', () => {
  it('hashes passcodes exactly like tsuzuri-mail, however they are typed', async () => {
    expect(await passcodeHash(TSUZURI.code)).toBe(TSUZURI.hash);
    expect(await passcodeHash(' 6dfae6cdwg ')).toBe(TSUZURI.hash);
    expect(normalizePasscode('o1-il')).toBe('0111');
    expect(looksLikeMemberPasscode('6dfae-6cdwg')).toBe(true);
    expect(looksLikeMemberPasscode('my-site-passcode')).toBe(false);
  });

  it('signs exactly like tsuzuri-mail and rejects tampering or stale timestamps', async () => {
    const secret = 'k'.repeat(40);
    expect(await signBody(secret, 1000, '{"a":1}')).toBe(TSUZURI.sig);
    expect(await verifyBody(secret, '1000', TSUZURI.sig, '{"a":1}', 1100)).toBe(true);
    expect(await verifyBody(secret, '1000', TSUZURI.sig, '{"a":2}', 1100)).toBe(false);
    expect(await verifyBody(secret, '1000', TSUZURI.sig, '{"a":1}', 1000 + 301)).toBe(false);
    expect(await verifyBody(secret, null, TSUZURI.sig, '{"a":1}', 1000)).toBe(false);
  });

  it('reads tsuzuri pairing codes and rejects anything else', () => {
    expect(decodePairingCode(` ${TSUZURI.pairing}\n`)).toEqual({ url: 'https://mail.example.com', token: 'x'.repeat(43) });
    expect(decodePairingCode('tzl1.???')).toBeNull();
    expect(decodePairingCode('hello')).toBeNull();
  });

  it('parses stored tag lists defensively', () => {
    expect(parseStringList('["a","b"]')).toEqual(['a', 'b']);
    expect(parseStringList('{oops')).toEqual([]);
    expect(parseStringList(null)).toEqual([]);
  });
});
