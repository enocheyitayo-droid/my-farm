import { SignJWT, jwtVerify } from 'jose';
import { createHash, timingSafeEqual } from 'node:crypto';

const encoder = new TextEncoder();
const secret = () => {
  const value = process.env.JWT_SECRET || '';
  if (value.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');
  return encoder.encode(value);
};

export async function createSession() {
  return new SignJWT({ role: 'admin' }).setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt().setExpirationTime('8h').sign(secret());
}

export async function isAdmin(req) {
  const token = String(req.headers.cookie || '').match(/(?:^|;\s*)farms_session=([^;]+)/)?.[1];
  if (!token) return false;
  try { return (await jwtVerify(token, secret())).payload.role === 'admin'; }
  catch { return false; }
}

export function tokenHash(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}

export function constantTimeTextEqual(a, b) {
  const x = createHash('sha256').update(String(a)).digest();
  const y = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(x, y);
}
