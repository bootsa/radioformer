import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';

export const COOKIE = 'rf_session';

const same = (a: string, b: string): boolean => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** The cookie value is derived from the admin token, so it needs no session store and dies when the token changes. */
export const sessionValue = (token: string): string => createHmac('sha256', token).update('radioformer-session-v1').digest('hex');

function cookieOf(req: FastifyRequest, name: string): string {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return '';
}

export function isAdmin(req: FastifyRequest, token: string | undefined): boolean {
  if (!token) return false;
  const bearer = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
  if (bearer && same(bearer, token)) return true;
  const cookie = cookieOf(req, COOKIE);
  return cookie !== '' && same(cookie, sessionValue(token));
}

export function setSessionCookie(reply: FastifyReply, token: string): void {
  reply.header('Set-Cookie', `${COOKIE}=${sessionValue(token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000`);
}
export function clearSessionCookie(reply: FastifyReply): void {
  reply.header('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`);
}

export { same as constantTimeEqual };

// ---- users (each has a token; the admin token stays the key to everything) ----
export const USER_COOKIE = 'rf_user';

export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');
export const newUserToken = (): string => randomBytes(24).toString('base64url');

/** `<id>.<signature>`: the signature covers the user's stored token hash, so a new token ends their old sessions. */
export const userSessionValue = (secret: string, id: number, tokenHash: string): string => `${id}.${createHmac('sha256', secret).update(`radioformer-user-v1:${id}:${tokenHash}`).digest('hex')}`;

export function setUserCookie(reply: FastifyReply, value: string): void {
  reply.header('Set-Cookie', `${USER_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000`);
}

/** The user id in a request: from a bearer token (their own token) or the session cookie. */
export function userIdOf(
  req: FastifyRequest,
  secret: string | undefined,
  lookup: { byTokenHash(hash: string): number | null; tokenHashOf(id: number): string | null },
): number | null {
  const bearer = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
  if (bearer) return lookup.byTokenHash(hashToken(bearer));
  if (!secret) return null;
  const cookie = cookieOf(req, USER_COOKIE);
  const id = Number(cookie.split('.')[0]);
  if (!Number.isInteger(id) || id <= 0) return null;
  const hash = lookup.tokenHashOf(id);
  return hash && same(cookie, userSessionValue(secret, id, hash)) ? id : null;
}

export function clearUserCookie(reply: FastifyReply): void {
  reply.header('Set-Cookie', `${USER_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`);
}
