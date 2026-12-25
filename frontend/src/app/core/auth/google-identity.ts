import { environment } from '../../../environments/environment';

interface GoogleIdApi {
  initialize: (cfg: {
    client_id: string;
    nonce?: string;
    callback: (resp: { credential?: string }) => void;
  }) => void;
  renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
}

declare global {
  interface Window {
    google?: { accounts?: { id?: GoogleIdApi } };
  }
}

function loadScript(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      reject(new Error('Could not load Google Sign-In. Check your connection and reload.'));
    };
    document.head.appendChild(script);
  });
}

/** Draws the Google button. Only call this on storva.online, www or localhost. */
export async function renderGoogleButton(
  host: HTMLElement,
  onCredential: (idToken: string) => void,
  nonce?: string,
): Promise<void> {
  await loadScript();
  const gsi = window.google?.accounts?.id;
  if (!gsi) throw new Error('Google Sign-In is unavailable. Reload and try again.');
  gsi.initialize({
    client_id: environment.googleClientId,
    nonce,
    callback: (response) => {
      if (response.credential) onCredential(response.credential);
    },
  });
  gsi.renderButton(host, { theme: 'outline', size: 'large', width: 300 });
}
