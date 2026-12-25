// Dummy values so reminder code runs; the test replaces fetch, so no email leaves the machine.
process.env['BREVO_API_KEY'] = 'ci-dummy';
process.env['MAIL_FROM'] = 'ci@storva.test';
process.env['APP_URL'] = 'https://storva.test';
process.env['RAZORPAY_WEBHOOK_SECRET'] ??= 'ci-dummy-webhook-secret';
