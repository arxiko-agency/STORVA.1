import { ROOT_DOMAIN } from '../routing/store-host';

const KEY = 'storva_handoff';

interface PendingSignIn {
  state: string;
  codeVerifier: string;
  redirect: string;
}

const base64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const random = (): string => base64Url(crypto.getRandomValues(new Uint8Array(32)));

/** Only same-site paths, so `?redirect=` cannot send shoppers elsewhere. */
export const safePath = (path: string | null): string =>
  path && path.startsWith('/') && !path.startsWith('//') && !path.includes('\\') ? path : '/';

/** Remembers a one-time secret on the store host and returns the central sign-in URL. */
export async function startStoreSignIn(storeSlug: string, redirect: string | null): Promise<string> {
  const pending: PendingSignIn = { state: random(), codeVerifier: random(), redirect: safePath(redirect) };
  sessionStorage.setItem(KEY, JSON.stringify(pending));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pending.codeVerifier));
  const query = new URLSearchParams({
    store: storeSlug,
    state: pending.state,
    challenge: base64Url(new Uint8Array(digest)),
  });
  return `https://${ROOT_DOMAIN}/auth/google?${query}`;
}

/** Returns the saved sign-in only if `state` matches the one this browser created. */
export function takePendingSignIn(state: string): PendingSignIn | null {
  const raw = sessionStorage.getItem(KEY);
  sessionStorage.removeItem(KEY);
  if (!raw) return null;
  const pending = JSON.parse(raw) as PendingSignIn;
  return pending.state === state ? pending : null;
}
