import type { NextFunction, Request, Response } from 'express';
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';

export interface AuthedRequest extends Request {
  userId: string;
}

export type TokenVerifier = (token: string) => Promise<{ userId: string }>;

/**
 * Verifies Supabase Auth access tokens. Uses the project's public signing keys (JWKS);
 * falls back to the legacy shared secret when one is configured.
 */
export function supabaseVerifier(supabaseUrl: string, legacySecret?: string): TokenVerifier {
  const issuer = `${supabaseUrl.replace(/\/$/, '')}/auth/v1`;
  const jwks = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));
  const secret = legacySecret ? new TextEncoder().encode(legacySecret) : null;

  return async (token) => {
    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(token, jwks, { issuer, audience: 'authenticated' }));
    } catch (e) {
      if (!secret) throw e;
      ({ payload } = await jwtVerify(token, secret, { issuer, audience: 'authenticated' }));
    }
    if (!payload.sub) throw new Error('Token has no subject');
    return { userId: payload.sub };
  };
}

export function requireUser(verify: TokenVerifier) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const m = req.headers.authorization?.match(/^Bearer (.+)$/);
    if (!m) return res.status(401).json({ error: 'Sign in required' });
    try {
      (req as AuthedRequest).userId = (await verify(m[1])).userId;
      next();
    } catch {
      res.status(401).json({ error: 'Session expired or invalid; sign in again' });
    }
  };
}
