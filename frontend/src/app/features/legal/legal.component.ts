import { Component, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { BUSINESS_DETAILS } from '../../core/config/business.config';

// An empty value is shown as missing rather than replaced with something made up.
const MISSING = '[not filled in]';
const BUSINESS = BUSINESS_DETAILS.name || MISSING;
const EMAIL = BUSINESS_DETAILS.email || MISSING;
const PHONE = BUSINESS_DETAILS.phone || MISSING;
const ADDRESS = BUSINESS_DETAILS.address || MISSING;

const PAGES: Record<string, { title: string; sections: [string, string][] }> = {
  privacy: {
    title: 'Privacy Policy',
    sections: [
      ['What we collect', 'Account details from Google sign-in (name, email), store and product details, and customer order details (name, phone, address).'],
      ['How we use it', 'To run your account and store, process orders and payments, and send service messages. We do not sell personal data.'],
      ['Who receives it', 'Google (sign-in, and Gemini AI for product text and photos you choose to process), Meta (WhatsApp messages and photos merchants send us), Razorpay (payments), our hosting and email providers, and the store you order from.'],
      ['Cart reminders', 'At checkout you can tick a box to get an email if you do not finish your order. It is never ticked for you, and only stores that switched reminders on show it. We use your email address and the items in your cart to send at most one reminder for that cart, through our email provider. No reminder is sent after you order.'],
      ['Stopping reminders', 'Untick the box before ordering, or use the unsubscribe link in the email. After you unsubscribe, that store cannot send you cart reminders again. Carts expire automatically. We keep your email address with your unsubscribe choice until you ask us to delete it.'],
      ['Product reviews', 'Only buyers with a delivered order can review a product. We store your rating, your text, your first name and the order it belongs to. The store approves or rejects each review. An approved review is public on the store, with your first name, the date and a verified buyer label. You can ask us to delete it.'],
      ['Your choices', `You can ask to see, correct or delete your data by writing to ${EMAIL}.`],
    ],
  },
  terms: {
    title: 'Terms of Service',
    sections: [
      ['Service', `STORVA is provided by ${BUSINESS} and lets merchants run online stores.`],
      ['Merchant duties', 'Merchants are responsible for their products, prices, delivery, taxes, refunds and compliance with the law.'],
      ['Prohibited use', 'Illegal, counterfeit or harmful goods are not allowed. We may suspend stores that break these terms.'],
      ['Plans', 'Paid plans are billed in advance through Razorpay. Limits for each plan are shown on the plans page.'],
    ],
  },
  refunds: {
    title: 'Refund and Cancellation Policy',
    sections: [
      ['STORVA subscriptions', `You can cancel a paid plan at any time. For billing mistakes or refund requests, write to ${EMAIL} within 7 days of payment.`],
      ['Store orders', 'Products are sold by the merchant, not by STORVA. Contact the store for cancellations, returns and refunds.'],
    ],
  },
  contact: {
    title: 'Contact Us',
    sections: [
      ['Business', BUSINESS],
      ['Email', EMAIL],
      ['Phone', PHONE],
      ['Address', ADDRESS],
    ],
  },
};

@Component({
  selector: 'app-legal',
  imports: [RouterLink],
  template: `
    <main style="max-width: 46rem; margin: 0 auto; padding: 2rem 1.25rem; line-height: 1.6">
      <a routerLink="/">← STORVA</a>
      <h1>{{ page.title }}</h1>
      @for (s of page.sections; track s[0]) {
        <h2 style="font-size: 1.1rem">{{ s[0] }}</h2>
        <p>{{ s[1] }}</p>
      }
    </main>
  `,
})
export class LegalComponent {
  readonly page = PAGES[inject(ActivatedRoute).snapshot.data['page'] as string];
}
