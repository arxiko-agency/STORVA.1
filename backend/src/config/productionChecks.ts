/**
 * Extra production-only configuration rules. Dependency-free so it is easy to test.
 * Returns [variable, message] pairs; messages never include secret values.
 */
export function productionConfigIssues(e: Record<string, string | undefined>): Array<[string, string]> {
  const issues: Array<[string, string]> = [];
  const get = (key: string): string => (e[key] ?? '').trim();
  const add = (key: string, message: string): void => void issues.push([key, message]);

  const uri = get('MONGODB_URI');
  const match = /^mongodb(\+srv)?:\/\/([^:@/]+):([^@/]+)@[^/]+(\/[^?]*)?(\?.*)?$/.exec(uri);
  if (!match) add('MONGODB_URI', 'must include a username and password');
  else if (!match[1] && !/[?&]authSource=[^&]+/.test(match[5] ?? '')) {
    add('MONGODB_URI', 'must set authSource explicitly');
  }

  if (get('JWT_SECRET') && get('JWT_SECRET') === get('JWT_REFRESH_SECRET')) {
    add('JWT_REFRESH_SECRET', 'must differ from JWT_SECRET');
  }

  const origins = get('CORS_ORIGIN').split(',').map((o) => o.trim()).filter(Boolean);
  if (origins.some((o) => !/^https:\/\/[A-Za-z0-9.-]+(:\d+)?$/.test(o))) {
    add('CORS_ORIGIN', 'must list exact https:// origins (no wildcard, path or trailing slash)');
  }
  if (get('APP_URL') && !get('APP_URL').startsWith('https://')) add('APP_URL', 'must use https://');

  if (get('COOKIE_SECURE') === 'false') add('COOKIE_SECURE', 'cannot be false in production');
  if (get('PAYMENT_TEST_MODE') === 'true') add('PAYMENT_TEST_MODE', 'cannot be true in production');

  const razorpay = ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET'];
  if (razorpay.some((key) => get(key))) {
    for (const key of razorpay) if (!get(key)) add(key, 'is required when Razorpay is configured');
    // RAZORPAY_ALLOW_TEST_KEYS is for a staging server only.
    const testAllowed =
      get('RAZORPAY_ALLOW_TEST_KEYS') === 'true' && get('RAZORPAY_KEY_ID').startsWith('rzp_test_');
    if (get('RAZORPAY_KEY_ID') && !get('RAZORPAY_KEY_ID').startsWith('rzp_live_') && !testAllowed) {
      add('RAZORPAY_KEY_ID', 'must be a live key (rzp_live_) in production');
    }
  }

  const google = get('GOOGLE_CLIENT_ID');
  if (google && !google.endsWith('.apps.googleusercontent.com')) {
    add('GOOGLE_CLIENT_ID', 'is not a Google OAuth web client ID');
  }

  if ((get('BREVO_API_KEY') || get('RESEND_API_KEY')) && !get('MAIL_FROM')) {
    add('MAIL_FROM', 'is required when an email API key is set');
  }
  return issues;
}
