export interface RazorpayCheckoutInstance {
  open(): void;
  on(
    event: string,
    handler: (response: { error?: { description?: string; reason?: string } }) => void,
  ): void;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayCheckoutInstance;
  }
}

export async function loadRazorpayCheckout(): Promise<NonNullable<Window['Razorpay']>> {
  if (typeof window === 'undefined') {
    throw new Error('Razorpay checkout is only available in the browser.');
  }

  if (!window.Razorpay) {
    await new Promise<void>((resolve, reject) => {
      const existing = document.querySelector<HTMLScriptElement>(
        'script[src="https://checkout.razorpay.com/v1/checkout.js"]',
      );
      if (existing) {
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener(
          'error',
          () => reject(new Error('Could not load Razorpay checkout.')),
          { once: true },
        );
        return;
      }

      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('Could not load Razorpay checkout.'));
      document.head.appendChild(script);
    });
  }

  if (!window.Razorpay) {
    throw new Error('Razorpay checkout is unavailable.');
  }
  return window.Razorpay;
}
