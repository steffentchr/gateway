import { createHmac, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = 'gateway_session';

export function signSession(accountId: number, secret: string): string {
  const value = String(accountId);
  return `${value}.${mac(value, secret)}`;
}

export function readSession(cookie: string | undefined, secret: string): number | null {
  if (!cookie) return null;
  const [value, signature] = cookie.split('.');
  if (!value || !signature) return null;
  const expected = Buffer.from(mac(value, secret));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  return Number(value);
}

function mac(value: string, secret: string) {
  return createHmac('sha256', secret).update(value).digest('base64url');
}
