import {spawn} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import net from 'node:net';
import {parseEnv} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import pg from 'pg';
import {controlPath, isPortUp as isUp, projectRoot, requestControl} from './local-control.mjs';

// Resolve paths from the launcher, including when it is run from another folder.
process.chdir(projectRoot);
const children = [];
let stopping = false;
let controller;
let stopPromise;
const run = (script, args = [], ipc = false) => {
  const child = spawn(process.execPath, [script, ...args], {
    stdio: ipc ? ['inherit', 'inherit', 'inherit', 'ipc'] : 'inherit',
    windowsHide: true,
  });
  children.push(child);
  return child;
};
const exited = (child) => child.exitCode !== null || child.signalCode !== null;
const waitExit = (child) => new Promise((resolve, reject) => {
  if (exited(child)) return resolve(child.exitCode ?? 1);
  child.once('error', reject);
  child.once('exit', (code) => resolve(code ?? 1));
});
function stop() {
  if (stopPromise) return stopPromise;
  stopping = true;
  stopPromise = cleanup();
  return stopPromise;
}
async function cleanup() {
  for (const child of [...children].reverse()) {
    if (exited(child)) continue;
    if (child.connected) {
      child.send({type: 'stop'});
      await waitExit(child);
    } else if (process.platform === 'win32') {
      // The Next CLI has its own server worker. Stop only this launcher's
      // process tree so a worker cannot keep port 5173 occupied after exit.
      const taskkill = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {stdio: 'ignore', windowsHide: true});
      await waitExit(taskkill);
      await waitExit(child);
    } else {
      child.kill('SIGTERM');
      await waitExit(child);
    }
  }
  if (controller?.listening) await new Promise((resolve) => controller.close(resolve));
}
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => { void stop().then(() => process.exit(0)); });
}

async function acquireController() {
  if (await requestControl('status', 500)) return false;
  controller = net.createServer((socket) => {
    socket.setTimeout(2000, () => socket.destroy());
    socket.on('error', () => socket.destroy());
    let request = '';
    socket.on('data', (data) => {
      request += data;
      if (request.length > 4096) return socket.destroy();
      if (!request.includes('\n')) return;
      let command;
      try { command = JSON.parse(request).command; } catch { return socket.destroy(); }
      if (!['status', 'stop'].includes(command)) return socket.destroy();
      socket.end(JSON.stringify({pid: process.pid, stopping}) + '\n');
      if (command === 'stop') void stop().then(() => process.exit(0));
    });
  });
  try {
    await new Promise((resolve, reject) => {
      controller.once('error', reject);
      controller.listen(controlPath, resolve);
    });
    return true;
  } catch (error) {
    if (error.code === 'EADDRINUSE' && await requestControl('status')) return false;
    throw error;
  }
}

async function waitForDatabase(child, timeout = 120000) {
  const deadline = Date.now() + timeout;
  let spawnError;
  child?.once('error', (error) => { spawnError = error; });
  while (!stopping && Date.now() < deadline) {
    if (spawnError) throw spawnError;
    if (child && exited(child)) throw new Error('Local PostgreSQL exited before it was ready. See var/postgres.log.');
    const connectionString = process.env.DATABASE_URL
      ?? (existsSync('.env.local') ? parseEnv(readFileSync('.env.local', 'utf8')).DATABASE_URL : undefined);
    if (connectionString) {
      const client = new pg.Client({connectionString, connectionTimeoutMillis: 1500, query_timeout: 1500});
      try {
        await client.connect();
        await client.query('SELECT 1');
        return;
      } catch {
        // A listening TCP port does not mean recovery, role/database creation,
        // or .env.local generation has finished. Retry the real app connection.
      } finally {
        await client.end().catch(() => {});
      }
    }
    await delay(300);
  }
  throw new Error('Local PostgreSQL did not become ready within 120 seconds. See var/postgres.log and .env.local.');
}

async function main() {
  if (!await acquireController()) {
    console.log('Lucifer Virtual Table is already starting or running. Open http://127.0.0.1:5173.');
    return;
  }
  const production = process.argv.includes('--production');
  if (production && !existsSync('.next/standalone/server.js')) {
    throw new Error('Production build is missing. Run npm run build first.');
  }
  const database = await isUp(55432) ? undefined : run('scripts/local-postgres.mjs', [], true);
  console.log(database ? 'Starting local PostgreSQL; waiting for the application database...' : 'Checking the application database...');
  await waitForDatabase(database);
  if (stopping) return;
  console.log('Application database is ready. Applying migrations...');
  if (await waitExit(run('scripts/migrate.mjs')) !== 0) throw new Error('Database migrations failed.');
  if (stopping) return;
  if (await isUp(5173)) {
    console.log('Port 5173 already has a server. Open http://127.0.0.1:5173 or stop it first.');
    // Keep a database started by this launcher alive for the existing server.
    if (database) await waitExit(database);
  } else {
    const server = production
      ? run('scripts/serve-production.mjs')
      : run('node_modules/next/dist/bin/next', ['dev', '--hostname', '127.0.0.1', '--port', '5173']);
    process.exitCode = await waitExit(server);
  }
}
try {
  await main();
} catch (error) {
  if (!stopping) {
    console.error(error.message);
    process.exitCode = 1;
  }
} finally {
  await stop();
}
