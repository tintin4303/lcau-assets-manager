import crypto from 'crypto';

/**
 * Signed session tokens for the built-in (bcrypt) account system.
 *
 * Format: `custom:<base64url(payload)>.<base64url(hmac-sha256)>`
 * The payload only carries identity + expiry. The role is always resolved
 * server-side from the account store, so a token can never grant more than
 * the account currently has (and disabled accounts stop working immediately).
 */

const TOKEN_PREFIX = 'custom:';
export const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

export interface TokenPayload {
  id: string;
  email: string;
  name?: string;
  iat: number;
  exp: number;
}

function getSecret(): string | null {
  // AUTH_SECRET is preferred. The Google private key is a stable, server-only
  // fallback so the app is never left with a guessable signing key.
  const secret = process.env.AUTH_SECRET || process.env.GOOGLE_PRIVATE_KEY;
  return secret && secret.length >= 16 ? secret : null;
}

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function sign(data: string, secret: string): Buffer {
  return crypto.createHmac('sha256', secret).update(data).digest();
}

export function signToken(user: { id: string; email: string; name?: string }): string {
  const secret = getSecret();
  if (!secret) {
    throw new Error('Server auth is not configured (set AUTH_SECRET).');
  }
  const now = Date.now();
  const payload: TokenPayload = {
    id: user.id,
    email: user.email,
    name: user.name,
    iat: now,
    exp: now + TOKEN_TTL_MS,
  };
  const body = b64url(JSON.stringify(payload));
  return `${TOKEN_PREFIX}${body}.${b64url(sign(body, secret))}`;
}

export function verifyToken(token: string): TokenPayload | null {
  const secret = getSecret();
  if (!secret || !token.startsWith(TOKEN_PREFIX)) return null;

  const [body, signature] = token.slice(TOKEN_PREFIX.length).split('.');
  if (!body || !signature) return null;

  const expected = sign(body, secret);
  let provided: Buffer;
  try {
    provided = Buffer.from(signature, 'base64url');
  } catch {
    return null;
  }
  if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as TokenPayload;
    if (!payload.email || typeof payload.exp !== 'number' || payload.exp < Date.now()) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}
