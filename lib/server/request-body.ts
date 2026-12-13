export class RequestBodyTooLarge extends Error {
  constructor(message = 'Запрос слишком большой') {
    super(message);
  }
}

export async function readRequestBytes(request: Request, maxBytes: number, limitMessage?: string) {
  const {body, headers} = request;
  if (Number(headers.get('content-length')) > maxBytes) {
    void body?.cancel().catch(() => {});
    throw new RequestBodyTooLarge(limitMessage);
  }
  if (!body) return new Uint8Array(0);

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) {
        void reader.cancel().catch(() => {});
        throw new RequestBodyTooLarge(limitMessage);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export async function readRequestJson(request: Request, maxBytes: number) {
  const bytes = await readRequestBytes(request, maxBytes);
  return JSON.parse(new TextDecoder().decode(bytes));
}
