/** Keeps a "return to" address inside this app, so a link cannot send people to another website. */
export function safePath(value: string | null): string {
  if (!value) return '/';
  try {
    const base = 'http://app.invalid';
    const url = new URL(value, base);
    return url.origin === base && value.startsWith('/') ? url.pathname + url.search : '/';
  } catch {
    return '/';
  }
}
