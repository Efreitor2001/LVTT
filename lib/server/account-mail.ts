import 'server-only';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import nodemailer from 'nodemailer';
import { digest, hashPassword } from './auth';
import { getPool } from './postgres';

type Purpose = 'verify-email' | 'reset-password';
type Account = { id: string; email: string };
type Redemption = { purpose: 'verify-email' } | { purpose: 'reset-password'; password: string };
const hours = 60 * 60 * 1000;

export async function sendAccountLink(account: Account, purpose: Purpose) {
  const secretFile = process.env.SMTP_URL_FILE;
  const smtpUrl = new URL((secretFile ? await readFile(secretFile, 'utf8') : process.env.SMTP_URL ?? '').trim());
  const publicUrl = new URL(process.env.PUBLIC_APP_URL ?? '');
  const from = process.env.SMTP_FROM;
  if (!from || !['smtp:', 'smtps:'].includes(smtpUrl.protocol) || !['http:', 'https:'].includes(publicUrl.protocol)) {
    throw new Error('Invalid account mail configuration');
  }

  const token = randomBytes(32).toString('hex');
  const tokenHash = digest(token);
  const verify = purpose === 'verify-email';
  const now = Date.now();
  const db = getPool();
  const link = new URL('/login', publicUrl);
  link.searchParams.set(verify ? 'verify' : 'reset', token);
  const transport = nodemailer.createTransport({
    url: smtpUrl.href,
    requireTLS: publicUrl.protocol === 'https:' && smtpUrl.protocol === 'smtp:',
    connectionTimeout: 10_000,
    greetingTimeout: 8_000,
    socketTimeout: 20_000,
  });

  await db.query('DELETE FROM account_email_tokens WHERE expires_at <= $1', [now]);
  await db.query('INSERT INTO account_email_tokens(token_hash,user_id,purpose,expires_at) VALUES($1,$2,$3,$4)',
    [tokenHash, account.id, purpose, now + (verify ? 24 : .5) * hours]);
  try {
    await transport.sendMail({
      from,
      to: account.email,
      subject: verify ? 'Подтверждение почты в Lucifer VTT' : 'Восстановление пароля в Lucifer VTT',
      text: verify
        ? 'Откройте ссылку и подтвердите почту. Ссылка действует 24 часа.\n\n' + link.href
        : 'Откройте ссылку и задайте новый пароль. Ссылка действует 30 минут.\n\n' + link.href +
          '\n\nЕсли вы не запрашивали восстановление, проигнорируйте письмо.',
    });
  } catch (error) {
    await db.query('DELETE FROM account_email_tokens WHERE token_hash=$1', [tokenHash]);
    throw error;
  } finally {
    transport.close();
  }
}

export async function redeemAccountLink(token: string, action: Redemption) {
  const db = getPool();
  const tokenHash = digest(token);
  const {rows: [link]} = await db.query<{user_id: string}>(
    'SELECT user_id FROM account_email_tokens WHERE token_hash=$1 AND purpose=$2 AND expires_at>$3',
    [tokenHash, action.purpose, Date.now()],
  );
  if (!link) return false;

  const hash = action.purpose === 'reset-password' ? await hashPassword(action.password) : null;
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    // Serialize verification and recovery for this account, including sibling links.
    await client.query('SELECT id FROM accounts WHERE id=$1 FOR UPDATE', [link.user_id]);
    const now = Date.now();
    const used = await client.query(
      'DELETE FROM account_email_tokens WHERE token_hash=$1 AND purpose=$2 AND expires_at>$3',
      [tokenHash, action.purpose, now],
    );
    if (!used.rowCount) {
      await client.query('ROLLBACK');
      return false;
    }

    if (hash === null) {
      await client.query('UPDATE accounts SET email_verified_at=COALESCE(email_verified_at,$2) WHERE id=$1', [link.user_id, now]);
      await client.query("DELETE FROM account_email_tokens WHERE user_id=$1 AND purpose='verify-email'", [link.user_id]);
    } else {
      await client.query('UPDATE accounts SET password_hash=$2,email_verified_at=COALESCE(email_verified_at,$3) WHERE id=$1', [link.user_id, hash, now]);
      await client.query('DELETE FROM sessions WHERE user_id=$1', [link.user_id]);
      await client.query('DELETE FROM account_email_tokens WHERE user_id=$1', [link.user_id]);
    }
    await client.query('COMMIT');
    return true;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
