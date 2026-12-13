import { z } from 'zod';
import { getPool } from '../../../../lib/server/postgres';
import {
  changePassword, digest, endSession, getCurrentUser, hashPassword,
  rateLimit, RateLimitError, startSession, verifyPassword,
} from '../../../../lib/server/auth';
import { hasAccountMail, requiresVerifiedEmail } from '../../../../lib/server/auth-settings';
import { redeemAccountLink, sendAccountLink } from '../../../../lib/server/account-mail';
import { sameOrigin } from '../../../../lib/server/origin';
import { readRequestJson, RequestBodyTooLarge } from '../../../../lib/server/request-body';

export const runtime = 'nodejs';
const hour = 3600000;
const email = z.string().trim().email().max(254).transform(value => value.toLowerCase());
const newPassword = z.string().min(12).max(128);
const token = z.string().regex(/^[a-f0-9]{64}$/);
const invalidCredentials = 'Неверная почта или пароль';

function clientKey(request: Request) {
  const address = process.env.TRUST_PROXY === 'true'
    ? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    : 'local';
  return digest(address || 'unknown');
}

async function requestAccountEmail(input: unknown, client: string, purpose: 'verify-email' | 'reset-password') {
  if (!hasAccountMail()) return Response.json({error: 'Почта для аккаунтов пока недоступна.'}, {status: 503});
  const {email: address} = z.object({email}).parse(input);
  await rateLimit('mail-client:' + client, 30, hour);
  await rateLimit('mail-address:' + purpose + ':' + digest(address), 4, hour);
  const {rows: [account]} = await getPool().query<{id: string; email: string; email_verified_at: number | null}>(
    'SELECT id,email,email_verified_at FROM accounts WHERE email=$1', [address],
  );
  if (account && (purpose === 'reset-password' || !account.email_verified_at)) await trySending(account, purpose);
  return Response.json({ok: true});
}

async function trySending(account: {id: string; email: string}, purpose: 'verify-email' | 'reset-password') {
  try {
    await sendAccountLink(account, purpose);
    return true;
  } catch {
    console.error('Account mail delivery failed', purpose);
    return false;
  }
}

async function register(input: unknown, clientKey: string) {
  if (requiresVerifiedEmail() && !hasAccountMail()) {
    return Response.json({error: 'Регистрация временно недоступна. Сервис подтверждения почты ещё не настроен.'}, {status: 503});
  }
  const data = z.object({email, password: newPassword, name: z.string().trim().min(1).max(60).optional()}).parse(input);
  await rateLimit('auth:' + digest(data.email), 10, 900000);
  await rateLimit('register:' + clientKey, 30, hour);
  const id = crypto.randomUUID(), now = Date.now(), hash = await hashPassword(data.password);
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query('INSERT INTO accounts(id,email,password_hash,created_at) VALUES($1,$2,$3,$4)', [id, data.email, hash, now]);
    await client.query('INSERT INTO profiles(user_id,name,created_at) VALUES($1,$2,$3)', [id, data.name ?? data.email.split('@')[0], now]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    if ((error as {code?: string}).code === '23505') {
      return Response.json({error: 'Аккаунт с этой почтой уже существует'}, {status: 409});
    }
    throw error;
  } finally {
    client.release();
  }

  if (requiresVerifiedEmail()) {
    const emailSent = await trySending({id, email: data.email}, 'verify-email');
    return Response.json({ok: true, verificationRequired: true, emailSent}, {status: 201});
  }
  await startSession(id, hash);
  return Response.json({ok: true}, {status: 201});
}

async function login(input: unknown, client: string) {
  const data = z.object({email, password: z.string().min(1).max(128)}).parse(input);
  await rateLimit('login-client:' + client, 60, 900000);
  await rateLimit('auth:' + digest(data.email), 10, 900000);
  const {rows: [account]} = await getPool().query<{id: string; password_hash: string; email_verified_at: number | null}>(
    'SELECT id,password_hash,email_verified_at FROM accounts WHERE email=$1', [data.email],
  );
  // Keep the password work comparable for known and unknown addresses.
  const fallback = 'scrypt-v1:' + '0'.repeat(48) + ':' + '0'.repeat(128);
  const valid = await verifyPassword(data.password, account?.password_hash ?? fallback);
  if (!account || !valid) return Response.json({error: invalidCredentials}, {status: 401});
  if (requiresVerifiedEmail() && !account.email_verified_at) {
    return Response.json({verificationRequired: true});
  }
  if (!await startSession(account.id, account.password_hash)) {
    return Response.json({error: invalidCredentials}, {status: 401});
  }
  return Response.json({ok: true});
}

export async function POST(request: Request, {params}: {params: Promise<{action: string}>}) {
  try {
    if (!sameOrigin(request)) return Response.json({error: 'Недопустимый источник запроса'}, {status: 403});
    const {action} = await params;
    if (action === 'logout') {
      await endSession();
      return Response.json({ok: true});
    }

    const input: unknown = await readRequestJson(request, 5000);
    const key = clientKey(request);
    switch (action) {
      case 'register': return await register(input, key);
      case 'login': return await login(input, key);
      case 'request-reset': return await requestAccountEmail(input, key, 'reset-password');
      case 'resend-verification': return await requestAccountEmail(input, key, 'verify-email');
      case 'verify-email':
      case 'reset-password': {
        await rateLimit('redeem-client:' + key, 30, 900000);
        const link = z.object({token}).parse(input);
        const ok = action === 'verify-email'
          ? await redeemAccountLink(link.token, {purpose: action})
          : await redeemAccountLink(link.token, {purpose: action, password: z.object({password: newPassword}).parse(input).password});
        return ok
          ? Response.json({ok: true})
          : Response.json({error: 'Ссылка устарела или уже использована. Запросите новую.'}, {status: 400});
      }
      case 'password': {
        const user = await getCurrentUser();
        if (!user) return Response.json({error: 'Войдите в аккаунт'}, {status: 401});
        const data = z.object({current: z.string().min(1).max(128), password: newPassword}).parse(input);
        await rateLimit('password:' + user.userId, 8, 900000);
        if (!await changePassword(user.userId, data.current, data.password)) {
          return Response.json({error: 'Текущий пароль неверен'}, {status: 400});
        }
        return Response.json({ok: true});
      }
      default: return Response.json({error: 'Маршрут не найден'}, {status: 404});
    }
  } catch (error) {
    if (error instanceof z.ZodError) {
      const message = error.issues.some(issue => issue.path.includes('token')) ? 'Ссылка недействительна.'
        : error.issues.some(issue => issue.path.includes('password')) ? 'Проверьте длину пароля.'
          : 'Проверьте введённые данные.';
      return Response.json({error: message}, {status: 400});
    }
    if (error instanceof RequestBodyTooLarge) return Response.json({error: error.message}, {status: 413});
    if (error instanceof SyntaxError) return Response.json({error: 'Некорректный запрос'}, {status: 400});
    if (error instanceof RateLimitError) return Response.json({error: error.message}, {status: 429});
    console.error('Authentication failed');
    return Response.json({error: 'Сервис входа недоступен. Попробуйте позже.'}, {status: 503});
  }
}
