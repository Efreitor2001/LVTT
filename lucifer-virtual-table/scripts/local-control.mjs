import {createHash} from 'node:crypto';
import net from 'node:net';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

export const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const identity = process.platform === 'win32' ? projectRoot.toLowerCase() : projectRoot;
const projectId = createHash('sha256').update(identity).digest('hex').slice(0, 20);
export const controlPath = process.platform === 'win32'
  ? `\\\\.\\pipe\\lucifer-vtt-${projectId}`
  : join(projectRoot, 'var', 'local-control.sock');

export function requestControl(command, timeout = 1500) {
  return new Promise((resolve) => {
    const socket = net.connect(controlPath);
    let response = '';
    const finish = (result) => { socket.destroy(); resolve(result); };
    socket.setTimeout(timeout, () => finish(null));
    socket.once('error', () => finish(null));
    socket.once('connect', () => socket.write(JSON.stringify({command}) + '\n'));
    socket.on('data', (data) => {
      response += data;
      if (response.length > 4096) return finish(null);
      if (response.includes('\n')) {
        try { finish(JSON.parse(response)); } catch { finish(null); }
      }
    });
    socket.once('end', () => finish(null));
  });
}

export function isPortUp(port) {
  return new Promise((resolve) => {
    const socket = net.connect({host: '127.0.0.1', port});
    const finish = (up) => { socket.destroy(); resolve(up); };
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
    socket.setTimeout(1000, () => finish(false));
  });
}
