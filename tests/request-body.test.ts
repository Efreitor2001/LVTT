import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readRequestBytes, readRequestJson, RequestBodyTooLarge } from '../lib/server/request-body';
import { loginDestination } from '../lib/login-return';

test('accepts JSON whose UTF-8 bytes fit inside the request limit', async () => {
  const data = {name: 'Новая сцена'};
  const body = JSON.stringify(data);
  const request = new Request('http://localhost/', {method: 'POST', body});
  assert.deepEqual(await readRequestJson(request, Buffer.byteLength(body)), data);
});

test('stops reading a stream as soon as it reaches the byte limit', async () => {
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(Uint8Array.of(1, 2));
      controller.enqueue(Uint8Array.of(3, 4));
    },
    cancel() { cancelled = true; },
  });
  const options = {method: 'POST', body, duplex: 'half'} as RequestInit;
  await assert.rejects(readRequestBytes(new Request('http://localhost/', options), 3), RequestBodyTooLarge);
  assert.equal(cancelled, true);
});

test('preserves the campaign return path and defaults to the local account', () => {
  const origin = 'https://table.example.test';
  assert.equal(loginDestination('/?setup=1', origin), origin + '/?setup=1');
  assert.equal(loginDestination(null, origin), origin + '/account');
  assert.equal(loginDestination('https://another.example.test/', origin), origin + '/account');
});
