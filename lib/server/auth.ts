import 'server-only';
import { cookies } from 'next/headers';
import { randomBytes, scrypt as nodeScrypt, timingSafeEqual, createHash } from 'node:crypto';
import { getPool } from './postgres';
import { requiresVerifiedEmail } from './auth-settings';

const SESSION = 'lvt_session';
const week = 7 * 86400000;

const scrypt = (password: string, salt: string) => new Promise<Buffer>((resolve, reject) => {
  nodeScrypt(password, salt, 64, {N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024},
    (error, key) => error ? reject(error) : resolve(key));
});

export type CurrentUser = { userId: string; displayName: string; email: string; fullName: string | null };

export const digest = (value: string) => createHash('sha256').update(value).digest('hex');

export async function hashPassword(password: string) {
  const salt = randomBytes(24).toString('hex');
  const hash = await scrypt(password, salt);
  return 'scrypt-v1:' + salt + ':' + hash.toString('hex');
}

export async function verifyPassword(password: string, encoded: string) {
  const [version, salt, hex] = encoded.split(':');
  if (version !== 'scrypt-v1' || !salt || !hex) return false;
  const hash = await scrypt(password, salt);
  const saved = Buffer.from(hex, 'hex');
  return hash.length === saved.length && timingSafeEqual(hash, saved);
}

export async function getCurrentUser(): Promise<CurrentUser | null> {
  const token = (await cookies()).get(SESSION)?.value;
  if (!token || token.length !== 64) return null;
  const {rows: [user]} = await getPool().query(
    'SELECT a.id,a.email,p.name FROM sessions s JOIN accounts a ON a.id=s.user_id JOIN profiles p ON p.user_id=a.id ' +
    'WHERE s.token_hash=$1 AND s.expires_at>$2 AND (NOT $3::boolean OR a.email_verified_at IS NOT NULL)',
    [digest(token), Date.now(), requiresVerifiedEmail()],
  );
  return user ? {userId: user.id, displayName: user.name, email: user.email, fullName: user.name} : null;
}

export async function startSession(userId: string, passwordHash: string) {
  const token = randomBytes(32).toString('hex'), now = Date.now();
  const db = getPool();
  await db.query('DELETE FROM sessions WHERE expires_at<$1', [now]);
  const result = await db.query(
    'INSERT INTO sessions(token_hash,user_id,expires_at,created_at) ' +
    'SELECT $1,id,$3,$4 FROM accounts WHERE id=$2 AND password_hash=$5 ' +
    'AND (NOT $6::boolean OR email_verified_at IS NOT NULL) FOR SHARE',
    [digest(token), userId, now + week, now, passwordHash, requiresVerifiedEmail()],
  );
  if (!result.rowCount) return false;
  (await cookies()).set(SESSION, token, {
    httpOnly: true,
    secure: process.env.AUTH_SECURE_COOKIE === 'true' ||
      (process.env.NODE_ENV === 'production' && process.env.AUTH_SECURE_COOKIE !== 'false'),
    sameSite: 'lax',
    path: '/',
    maxAge: week / 1000,
  });
  return true;
}

export async function endSession() {
  const jar = await cookies(), token = jar.get(SESSION)?.value;
  if (token) await getPool().query('DELETE FROM sessions WHERE token_hash=$1', [digest(token)]);
  jar.delete(SESSION);
}

export async function changePassword(userId: string, current: string, password: string) {
  const db = getPool();
  const {rows: [account]} = await db.query<{password_hash: string}>('SELECT password_hash FROM accounts WHERE id=$1', [userId]);
  if (!account || !await verifyPassword(current, account.password_hash)) return false;
  const session = (await cookies()).get(SESSION)?.value;
  const newHash = await hashPassword(password);
  const {rows: [result]} = await db.query<{changed: boolean}>(
    'WITH changed AS (UPDATE accounts SET password_hash=$3 WHERE id=$1 AND password_hash=$2 RETURNING id), ' +
    'sessions_revoked AS (DELETE FROM sessions USING changed WHERE user_id=changed.id AND token_hash<>$4), ' +
    "links_revoked AS (DELETE FROM account_email_tokens USING changed WHERE user_id=changed.id AND purpose='reset-password') " +
    'SELECT EXISTS(SELECT 1 FROM changed) AS changed',
    [userId, account.password_hash, newHash, session ? digest(session) : ''],
  );
  return result.changed;
}

export class RateLimitError extends Error {}

export async function rateLimit(key: string, limit: number, period: number) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [key]);
    const now = Date.now();
    const count = await client.query('SELECT COUNT(*) AS n FROM auth_attempts WHERE key=$1 AND created_at>$2', [key, now - period]);
    if (Number(count.rows[0].n) >= limit) throw new RateLimitError('Слишком много попыток. Попробуйте позднее.');
    await client.query('INSERT INTO auth_attempts(key,created_at) VALUES($1,$2)', [key, now]);
    await client.query('DELETE FROM auth_attempts WHERE created_at<$1', [now - 86400000]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
