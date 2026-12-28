export class HttpFailure extends Error {
  constructor(message: string, readonly status: number) {super(message);}
}

export class TransferInterrupted extends Error {
  constructor() {super('Связь с сервером прервалась. Попробуйте ещё раз.');}
}

export async function responseJson<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => null) as (T & {error?: string}) | null;
  if (!response.ok) throw new HttpFailure(data?.error ?? 'Сервер вернул ошибку HTTP ' + response.status, response.status);
  if (data === null) throw new HttpFailure('Ответ сервера оборвался', 502);
  return data;
}

export async function retryTransfer<T>(transfer: () => Promise<T>, signal?:AbortSignal): Promise<T> {
  for (const delay of [0, 250, 700]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    signal?.throwIfAborted();
    try {
      return await transfer();
    } catch (error) {
      const interrupted = error instanceof TypeError
        || error instanceof DOMException && error.name === 'TimeoutError'
        || error instanceof HttpFailure && [408, 429, 500, 502, 503, 504].includes(error.status);
      if (!interrupted) throw error;
    }
  }
  throw new TransferInterrupted();
}
