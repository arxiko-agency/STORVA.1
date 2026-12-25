import { INDIAN_STATES } from '../../../core/config/indian-states';
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { CheckoutQuote, OrderConfirmation } from '../../../core/models/cart.model';
import { CartService } from '../../../core/services/cart.service';
import { NotificationService } from '../../../core/services/notification.service';
import {
  PaymentService,
  PaymentSessionResponse,
} from '../../../core/services/payment.service';
import { loadRazorpayCheckout } from '../../../core/services/razorpay-loader';
import { LoadingSpinnerComponent } from '../../../shared/components/loading-spinner/loading-spinner.component';
import { getStoreSlugFromHost, storeLink } from '../../../core/routing/store-host';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-checkout',
  standalone: true,
  imports: [CommonModule, FormsModule, ReactiveFormsModule, RouterLink, LoadingSpinnerComponent],
  templateUrl: './checkout.component.html',
  styleUrl: './checkout.component.css',
})
export class CheckoutComponent implements OnInit {
  readonly storeLink = storeLink;
  readonly states = INDIAN_STATES;
  private readonly fb = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly cartService = inject(CartService);
  private readonly paymentService = inject(PaymentService);
  private readonly notifications = inject(NotificationService);

  readonly slug = signal('');
  readonly loading = signal(true);
  readonly submitting = signal(false);
  readonly error = signal<string | null>(null);
  readonly quote = signal<CheckoutQuote | null>(null);
  readonly confirmation = signal<OrderConfirmation | null>(null);
  readonly pendingPaymentSession = signal<PaymentSessionResponse | null>(null);
  readonly unpaidOrder = signal<OrderConfirmation | null>(null);
  readonly appliedCouponCode = signal<string | null>(null);
  readonly couponError = signal<string | null>(null);
  couponInput = '';
  shippingMethodId = '';
  /** Set while the entered state or method cannot be priced; blocks ordering. */
  readonly deliveryError = signal<string | null>(null);
  private quoteRequest = 0;
  /** Never pre-ticked: the shopper has to opt in. */
  reminderConsent = false;
  private idempotencyKey = '';

  readonly form = this.fb.nonNullable.group({
    fullName: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(120)]],
    email: ['', [Validators.required, Validators.email]],
    phone: ['', [Validators.required, Validators.minLength(7), Validators.pattern(/^[0-9+\-\s()]+$/)]],
    shipLine1: ['', [Validators.required, Validators.minLength(3)]],
    shipLine2: [''],
    shipCity: ['', [Validators.required, Validators.minLength(2)]],
    shipState: ['', [Validators.required, Validators.minLength(2)]],
    shipPostalCode: ['', [Validators.required, Validators.minLength(4)]],
    shipCountry: ['India', [Validators.required]],
    sameAsShipping: [true],
    billLine1: [''],
    billLine2: [''],
    billCity: [''],
    billState: [''],
    billPostalCode: [''],
    billCountry: ['India'],
    paymentMethod: ['cod' as 'cod' | 'online'],
    notes: ['', [Validators.maxLength(500)]],
  });

  ngOnInit(): void {
    this.route.paramMap.subscribe((params) => {
      const s = params.get('slug') ?? '';
      this.slug.set(s);
      if (s) this.loadQuote();
    });
  }

  loadQuote(couponCode?: string): void {
    this.loading.set(true);
    this.error.set(null);

    // An empty cart has no quote: asking for one only logs a 400 in the console.
    const known = this.cartService.cart();
    if (known?.storeSlug === this.slug() && known.itemCount > 0) {
      this.cartService.whenSettled().subscribe(() => this.requestQuote(couponCode));
      return;
    }
    this.cartService.loadCart(this.slug()).subscribe({
      next: (cart) => {
        if (cart.itemCount > 0) {
          this.requestQuote(couponCode);
          return;
        }
        this.quote.set(null);
        this.error.set('Your cart is empty');
        this.loading.set(false);
      },
      error: () => this.requestQuote(couponCode),
    });
  }

  /** Re-prices after the state or shipping method changes, without reloading the page. */
  refreshQuote(): void {
    this.requestQuote(this.appliedCouponCode() ?? undefined, true);
  }

  private requestQuote(couponCode?: string, delivery = false): void {
    const request = ++this.quoteRequest;
    this.cartService.getCheckoutQuote(this.slug(), couponCode, {
      shippingState: this.form.controls.shipState.value.trim(),
      shippingMethodId: this.shippingMethodId,
    }).subscribe({
      next: (q) => {
        if (request !== this.quoteRequest) return;
        this.deliveryError.set(null);
        this.quote.set(q);
        if (!q.codAvailable && q.onlinePaymentAvailable) {
          this.form.controls.paymentMethod.setValue('online');
        } else if (!q.onlinePaymentAvailable) {
          this.form.controls.paymentMethod.setValue('cod');
        }
        this.appliedCouponCode.set(q.pricing.couponCode ?? null);
        this.couponError.set(null);
        this.idempotencyKey =
          typeof crypto !== 'undefined' && 'randomUUID' in crypto
            ? crypto.randomUUID()
            : `ord_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
        this.loading.set(false);
      },
      error: (err: Error) => {
        if (request !== this.quoteRequest) return;
        if (delivery) {
          this.deliveryError.set(err.message);
          return;
        }
        if (couponCode) {
          this.couponError.set(err.message);
          this.loading.set(false);
          return;
        }
        this.error.set(err.message);
        this.loading.set(false);
      },
    });
  }

  applyCoupon(): void {
    const code = this.couponInput.trim();
    if (!code) return;
    this.loadQuote(code);
  }

  removeCoupon(): void {
    this.couponInput = '';
    this.appliedCouponCode.set(null);
    this.couponError.set(null);
    this.loadQuote();
  }

  /** Saves or withdraws consent. Failing here must never block checkout. */
  saveReminderConsent(): void {
    const email = this.form.controls.email;
    if (this.reminderConsent && email.invalid) return;
    this.cartService
      .setReminderConsent(this.slug(), {
        consent: this.reminderConsent,
        email: this.reminderConsent ? email.value.trim() : undefined,
        onStoreHost: Boolean(getStoreSlugFromHost()),
      })
      .subscribe({ error: () => undefined });
  }

  onEmailBlur(): void {
    if (this.reminderConsent) this.saveReminderConsent();
  }

  submitOrder(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const v = this.form.getRawValue();
    if (!v.sameAsShipping && (!v.billLine1.trim() || !v.billCity.trim() || !v.billState.trim() || !v.billPostalCode.trim())) {
      this.error.set('Please complete all required billing address fields.');
      return;
    }

    this.submitting.set(true);
    this.error.set(null);

    const shippingAddress = {
      line1: v.shipLine1.trim(),
      line2: v.shipLine2.trim() || undefined,
      city: v.shipCity.trim(),
      state: v.shipState.trim(),
      postalCode: v.shipPostalCode.trim(),
      country: v.shipCountry.trim(),
    };

    const billingAddress = v.sameAsShipping
      ? undefined
      : {
          line1: v.billLine1.trim(),
          line2: v.billLine2.trim() || undefined,
          city: v.billCity.trim(),
          state: v.billState.trim(),
          postalCode: v.billPostalCode.trim(),
          country: v.billCountry.trim(),
        };

    this.cartService
      .placeOrder(
        this.slug(),
        {
          customer: {
            fullName: v.fullName.trim(),
            email: v.email.trim(),
            phone: v.phone.trim(),
          },
          shippingAddress,
          sameAsShipping: v.sameAsShipping,
          billingAddress,
          paymentMethod: v.paymentMethod,
          couponCode: this.appliedCouponCode() ?? undefined,
          shippingMethodId: this.shippingMethodId || undefined,
          notes: v.notes.trim() || undefined,
        },
        this.idempotencyKey,
      )
      .subscribe({
        next: (order) => {
          if (v.paymentMethod === 'online') {
            this.unpaidOrder.set(order);
            this.startOnlinePayment(order);
            return;
          }
          this.confirmation.set(order);
          this.submitting.set(false);
          this.notifications.show(`Order ${order.orderNumber} confirmed!`, 'success', 4000);
        },
        error: (err: Error) => {
          this.error.set(err.message);
          this.submitting.set(false);
        },
      });
  }

  retryPayment(): void {
    const order = this.unpaidOrder();
    if (!order) return;
    this.submitting.set(true);
    this.error.set(null);
    this.startOnlinePayment(order);
  }

  private startOnlinePayment(order: OrderConfirmation): void {
    this.paymentService.createPaymentSession(this.slug(), order.id).subscribe({
      next: (session) => {
        if (session.isSimulatedTest) {
          this.pendingPaymentSession.set(session);
          this.submitting.set(false);
          return;
        }
        void this.openRazorpayModal(order, session);
      },
      error: (err: Error) => {
        this.error.set(err.message);
        this.submitting.set(false);
      },
    });
  }

  private async openRazorpayModal(
    order: OrderConfirmation,
    session: PaymentSessionResponse,
  ): Promise<void> {
    try {
      const Razorpay = await loadRazorpayCheckout();
      const rz = new Razorpay({
        key: session.keyId,
        amount: session.amountPaise,
        currency: session.currency,
        name: this.quote()?.store.name ?? 'STORVA',
        order_id: session.gatewayOrderId,
        prefill: {
          name: this.form.controls.fullName.value,
          email: this.form.controls.email.value,
          contact: this.form.controls.phone.value,
        },
        handler: (resp: {
          razorpay_order_id: string;
          razorpay_payment_id: string;
          razorpay_signature: string;
        }) => {
          this.verifyGatewayPayment(
            order.id,
            resp.razorpay_order_id,
            resp.razorpay_payment_id,
            resp.razorpay_signature,
          );
        },
        modal: {
          ondismiss: () => {
            this.handlePaymentFailure(order.id, 'Payment cancelled by customer', true);
          },
        },
      });

      rz.on('payment.failed', (resp) => {
        this.handlePaymentFailure(
          order.id,
          resp.error?.description ?? 'Payment failed',
          false,
        );
      });

      rz.open();
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'Unable to launch payment gateway');
      this.submitting.set(false);
    }
  }

  completeSimulatedTestPayment(): void {
    const session = this.pendingPaymentSession();
    if (!session || !session.testPaymentIdHint || !session.testSignatureHint) return;

    this.submitting.set(true);
    this.verifyGatewayPayment(
      session.orderId,
      session.gatewayOrderId,
      session.testPaymentIdHint,
      session.testSignatureHint,
    );
  }

  cancelSimulatedTestPayment(): void {
    const session = this.pendingPaymentSession();
    if (!session) return;
    this.pendingPaymentSession.set(null);
    this.handlePaymentFailure(session.orderId, 'Payment cancelled in test mode', true);
  }

  private verifyGatewayPayment(
    orderId: string,
    razorpayOrderId: string,
    razorpayPaymentId: string,
    razorpaySignature: string,
  ): void {
    this.paymentService
      .verifyPayment(this.slug(), orderId, {
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature,
      })
      .subscribe({
        next: (verifiedOrder) => {
          this.pendingPaymentSession.set(null);
          this.unpaidOrder.set(null);
          this.confirmation.set(verifiedOrder);
          this.submitting.set(false);
          this.notifications.show(`Payment verified for ${verifiedOrder.orderNumber}!`, 'success', 4000);
        },
        error: (err: Error) => {
          this.error.set(err.message);
          this.submitting.set(false);
        },
      });
  }

  private handlePaymentFailure(orderId: string, reason: string, cancelled: boolean): void {
    this.paymentService
      .reportPaymentFailure(this.slug(), orderId, { reason, cancelled })
      .subscribe({
        complete: () => {
          this.error.set(reason);
          this.submitting.set(false);
        },
        error: () => {
          this.error.set(reason);
          this.submitting.set(false);
        },
      });
  }
}
