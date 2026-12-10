import { SignJWT, jwtVerify } from 'jose';
import { timingSafeEqual, scryptSync } from 'node:crypto';

const secret = () => new TextEncoder().encode(process.env.JWT_SECRET || 'dev-secret-change-me');

export async function createSession() {
  return new SignJWT({ admin: true })
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('8h')
    .sign(secret());
}

export async function verifySession(token) {
  try {
    const { payload } = await jwtVerify(token, secret());
    return !!payload.admin;
  } catch {
    return false;
  }
}

export function safeEqual(a, b) {
  const x = scryptSync(a, 'farms-login', 32);
  const y = scryptSync(b, 'farms-login', 32);
  return timingSafeEqual(x, y);
}

export async function isAdmin(cookies) {
  const match = (cookies || '').match(/farms_session=([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/);
  return match ? verifySession(match[1]) : false;
}

export function sessionCookie(jwt) {
  return `farms_session=${jwt}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800; Secure`;
}

export function clearCookie() {
  return 'farms_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0; Secure';
}
