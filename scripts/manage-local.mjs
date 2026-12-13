import {spawn} from 'node:child_process';
import {closeSync, existsSync, mkdirSync, openSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {isPortUp, projectRoot, requestControl} from './local-control.mjs';

process.chdir(projectRoot);
const action = process.argv[2];
const noBrowser = process.argv.includes('--no-browser');
const production = process.argv.includes('--production');
const appUrl = 'http://127.0.0.1:5173';
const logHint = 'Журналы: lucifer-virtual-table\\var\\local-launch.stdout.log и local-launch.stderr.log.';

async function healthy() {
  try {
    const response = await fetch(appUrl + '/api/health', {signal: AbortSignal.timeout(2000)});
    return response.ok && (await response.json()).status === 'ok';
  } catch { return false; }
}

function openBrowser() {
  if (noBrowser) return;
  // Hand the fixed local URL to the system's default browser.
  const browser = process.platform === 'win32'
    ? spawn('rundll32.exe', ['url.dll,FileProtocolHandler', appUrl], {stdio: 'ignore', windowsHide: true, detached: true})
    : spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [appUrl], {stdio: 'ignore', detached: true});
  browser.on('error', () => console.log('Откройте ' + appUrl + ' в браузере.'));
  browser.unref();
}

async function start() {
  if (!existsSync('node_modules/next/package.json')) throw new Error('Сначала выполните npm ci в папке lucifer-virtual-table.');
  if (production && !existsSync('.next/standalone/server.js')) throw new Error('Сначала выполните npm run build в папке lucifer-virtual-table.');
  let status = await requestControl('status');
  if (status?.stopping) throw new Error('Стол ещё останавливается. Дождитесь завершения и повторите запуск.');
  let child;
  let spawnError;
  if (!status) {
    if (await isPortUp(5173)) throw new Error('Порт 5173 занят другим запуском. Остановите его перед использованием .bat-файлов.');
    mkdirSync('var', {recursive: true});
    const stdout = openSync('var/local-launch.stdout.log', 'a');
    const stderr = openSync('var/local-launch.stderr.log', 'a');
    try {
      child = spawn(process.execPath, [join(projectRoot, 'scripts/run-local.mjs'), ...(production ? ['--production'] : [])], {
        cwd: projectRoot, detached: true, windowsHide: true, stdio: ['ignore', stdout, stderr],
      });
      child.once('error', (error) => { spawnError = error; });
      child.unref();
    } finally { closeSync(stdout); closeSync(stderr); }
    console.log('Запускаю стол и PostgreSQL...');
  } else {
    console.log('Проверяю уже запущенный стол...');
  }
  const deadline = Date.now() + 150000;
  while (Date.now() < deadline) {
    if (spawnError) throw spawnError;
    status = await requestControl('status', 500);
    if (status && !status.stopping && await healthy()) {
      console.log('Стол и PostgreSQL работают: ' + appUrl);
      openBrowser();
      return;
    }
    if (child?.exitCode != null && !status) throw new Error('Запуск завершился с ошибкой. ' + logHint);
    await delay(300);
  }
  if (child && status?.pid === child.pid) await requestControl('stop');
  throw new Error('Стол не стал готов к работе за 150 секунд. ' + logHint);
}

async function stopDatabase() {
  if (!existsSync('var/postgres/postmaster.pid')) return;
  const child = spawn(process.execPath, [join(projectRoot, 'scripts/local-postgres.mjs'), '--stop'], {stdio: 'inherit', windowsHide: true});
  const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', resolve); });
  if (code !== 0) throw new Error('Не удалось остановить локальную PostgreSQL. См. var/postgres.log.');
}

async function stop() {
  const status = await requestControl('status');
  if (status) {
    console.log('Останавливаю стол и PostgreSQL...');
    await requestControl('stop');
    const deadline = Date.now() + 45000;
    while (await requestControl('status', 500)) {
      if (Date.now() >= deadline) throw new Error('Остановка не завершилась за 45 секунд. ' + logHint);
      await delay(200);
    }
  }
  if (await isPortUp(5173)) throw new Error('На порту 5173 остался сервер без управления этим запускатором. Остановите его в его терминале.');
  await stopDatabase();
  if (await isPortUp(55432)) throw new Error('Порт 55432 занят другим процессом. Стол остановлен, проверьте процесс базы.');
  console.log('Стол и PostgreSQL остановлены.');
}

try {
  if (!['start', 'stop', 'restart'].includes(action)) throw new Error('Используйте start, stop или restart.');
  if (action === 'stop' || action === 'restart') await stop();
  if (action === 'start' || action === 'restart') await start();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
