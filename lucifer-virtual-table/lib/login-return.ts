export function loginDestination(returnTo: string | null, origin: string): string {
  const fallback = new URL('/account', origin);
  if (!returnTo?.startsWith('/')) return fallback.href;

  try {
    const destination = new URL(returnTo, fallback);
    return destination.origin === fallback.origin ? destination.href : fallback.href;
  } catch {
    return fallback.href;
  }
}
