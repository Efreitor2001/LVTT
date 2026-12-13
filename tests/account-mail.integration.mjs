import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, expect } from '@playwright/test';
import pg from 'pg';

const databaseUrl = process.env.VTT_TEST_DATABASE_URL;
assert.ok(databaseUrl, 'Set VTT_TEST_DATABASE_URL to a migrated, disposable PostgreSQL database');
assert.ok(['localhost', '127.0.0.1'].includes(new URL(databaseUrl).hostname), 'Use a loopback database for this integration test');
const email = 'mail-test-' + crypto.randomUUID() + '@example.test';
const host = '127.0.0.1';
const mail = [];

// A loopback SMTP capture server for the two test messages. It never relays mail.
const smtp = createServer(socket => {
  let pending = '', message = '', readingData = false;
  socket.setEncoding('utf8');
  socket.on('error', () => socket.destroy());
  socket.write('220 local-test ESMTP\r\n');
  socket.on('data', data => {
    pending += data;
    let lineEnd;
    while ((lineEnd = pending.indexOf('\r\n')) !== -1) {
      const line = pending.slice(0, lineEnd);
      pending = pending.slice(lineEnd + 2);
      if (readingData) {
        if (line === '.') {
          mail.push(message);
          message = '';
          readingData = false;
          socket.write('250 saved locally\r\n');
        } else {
          message += line + '\r\n';
        }
      } else if (/^(EHLO|HELO) /i.test(line)) {
        socket.write('250 local-test\r\n');
      } else if (/^MAIL FROM:/i.test(line) || (/^RCPT TO:/i.test(line) && line.includes(email))) {
        socket.write('250 OK\r\n');
      } else if (line === 'DATA') {
        readingData = true;
        socket.write('354 Send data\r\n');
      } else if (line === 'QUIT') {
        socket.end('221 Bye\r\n');
      } else {
        socket.write('550 test recipient required\r\n');
      }
    }
  });
});

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, host, () => resolve(server.address().port));
  });
}

await listen(smtp);
const portProbe = createServer();
const appPort = await listen(portProbe);
await new Promise(resolve => portProbe.close(resolve));
const base = 'http://' + host + ':' + appPort;
const app = spawn(process.execPath, ['scripts/serve-production.mjs'], {
  stdio: 'inherit', windowsHide: true,
  env: {...process.env, PORT: String(appPort), DATABASE_URL: databaseUrl, PUBLIC_APP_URL: base,
    AUTH_SECURE_COOKIE: 'false', AUTH_REQUIRE_EMAIL_VERIFICATION: 'true',
    SMTP_FROM: 'table@example.test', SMTP_URL_FILE: '', SMTP_URL: 'smtp://' + host + ':' + smtp.address().port},
});
const stopped = new Promise((resolve, reject) => {
  app.once('exit', resolve);
  app.once('error', reject);
});

function emailLink(kind) {
  const text = mail.map(message => {
    const boundary = message.indexOf('\r\n\r\n');
    const headers = message.slice(0, boundary);
    const body = message.slice(boundary + 4);
    return /^Content-Transfer-Encoding: base64$/im.test(headers)
      ? Buffer.from(body, 'base64').toString('utf8')
      : body.replace(/=\r\n/g, '').replace(/=3D/g, '=');
  }).join('\n');
  const match = text.match(new RegExp('http://127\\.0\\.0\\.1:' + appPort + '/login\\?' + kind + '=[a-f0-9]{64}'));
  return match?.[0];
}

let browser;
try {
  await expect.poll(async () => {
    try { return (await fetch(base + '/api/health')).status; } catch { return 0; }
  }, {timeout: 30_000}).toBe(200);
  browser = await chromium.launch({channel: process.env.VTT_TEST_BROWSER ?? 'msedge', headless: true});
  const loginWindow = await browser.newPage();
  const mailWindow = await browser.newPage();
  const password = 'Initial-test-password-2026';
  await loginWindow.goto(base + '/login');
  await loginWindow.getByRole('button', {name: 'Зарегистрироваться', exact: true}).click();
  await loginWindow.getByLabel('Имя за столом').fill('Почтовая проверка');
  await loginWindow.getByLabel('Электронная почта').fill(email);
  await loginWindow.getByLabel('Пароль', {exact: true}).fill(password);
  await loginWindow.getByRole('button', {name: 'Создать аккаунт', exact: true}).click();
  await expect(loginWindow.getByRole('status')).toContainText('Письмо для подтверждения отправлено');
  assert.equal((await loginWindow.request.get(base + '/api/profile')).status(), 401);
  await expect.poll(() => emailLink('verify')).toBeTruthy();
  await mailWindow.goto(emailLink('verify'));
  await mailWindow.getByRole('button', {name: 'Подтвердить почту', exact: true}).click();
  await expect(mailWindow.getByRole('status')).toContainText('Почта подтверждена');

  await loginWindow.getByRole('button', {name: 'Войти', exact: true}).click();
  await loginWindow.getByLabel('Пароль', {exact: true}).fill(password);
  await loginWindow.getByRole('button', {name: 'Войти', exact: true}).click();
  await expect(loginWindow).toHaveURL(base + '/account');
  assert.equal((await loginWindow.request.get(base + '/api/profile')).status(), 200);

  await mailWindow.getByRole('button', {name: 'Забыли пароль?', exact: true}).click();
  await mailWindow.getByLabel('Электронная почта').fill(email);
  await mailWindow.getByRole('button', {name: 'Отправить ссылку', exact: true}).click();
  await expect.poll(() => emailLink('reset')).toBeTruthy();
  const resetLink = emailLink('reset');
  const nextPassword = 'Recovered-test-password-2026';
  await mailWindow.goto(resetLink);
  await mailWindow.getByLabel('Новый пароль', {exact: true}).fill(nextPassword);
  await mailWindow.getByRole('button', {name: 'Сохранить новый пароль', exact: true}).click();
  await expect(mailWindow.getByRole('status')).toContainText('Пароль сохранён');
  assert.equal((await loginWindow.request.get(base + '/api/profile')).status(), 401);
  const reused = await mailWindow.request.post(base + '/api/auth/reset-password', {
    data: {token: new URL(resetLink).searchParams.get('reset'), password: nextPassword},
  });
  assert.equal(reused.status(), 400);
  await mailWindow.getByLabel('Электронная почта').fill(email);
  await mailWindow.getByLabel('Пароль', {exact: true}).fill(nextPassword);
  await mailWindow.getByRole('button', {name: 'Войти', exact: true}).click();
  await expect(mailWindow).toHaveURL(base + '/account');
  console.log('PASS: SMTP verification, gated login, password recovery, session revocation and one-time links.');
} finally {
  await browser?.close();
  app.kill();
  await stopped;
  smtp.close();
  // Allow SMTP sockets to exit before deleting the isolated test account.
  await delay(50);
  const client = new pg.Client({connectionString: databaseUrl});
  await client.connect();
  try { await client.query('DELETE FROM accounts WHERE email=$1', [email]); }
  finally { await client.end(); }
}
