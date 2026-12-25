import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import {
  BillingInterval,
  PlanId,
  StorvaPlan,
  SubscriptionCheckoutSession,
  SubscriptionOverview,
} from '../../core/models/subscription.model';
import { NotificationService } from '../../core/services/notification.service';
import { loadRazorpayCheckout } from '../../core/services/razorpay-loader';
import { SubscriptionService } from '../../core/services/subscription.service';
import { LoadingSpinnerComponent } from '../../shared/components/loading-spinner/loading-spinner.component';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-subscriptions',
  standalone: true,
  imports: [CommonModule, LoadingSpinnerComponent],
  templateUrl: './subscriptions.component.html',
  styleUrl: './subscriptions.component.css',
})
export class SubscriptionsComponent implements OnInit {
  private readonly subService = inject(SubscriptionService);
  private readonly notifications = inject(NotificationService);

  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly overview = signal<SubscriptionOverview | null>(null);
  readonly interval = signal<BillingInterval>('monthly');
  readonly pendingCheckout = signal<SubscriptionCheckoutSession | null>(null);

  ngOnInit(): void {
    this.loadOverview();
  }

  loadOverview(): void {
    this.loading.set(true);
    this.error.set(null);
    this.subService.getOverview().subscribe({
      next: (data) => {
        this.overview.set(data);
        // Show the price of the scheduled plan, so renewing pays for the interval chosen.
        if (data.entitlements.effectivePlanId === 'free' && data.subscription.scheduledInterval) {
          this.interval.set(data.subscription.scheduledInterval);
        }
        this.loading.set(false);
      },
      error: (err: Error) => {
        this.error.set(err.message);
        this.loading.set(false);
      },
    });
  }

  setInterval(next: BillingInterval): void {
    this.interval.set(next);
  }

  startTrial(planId: 'growth' | 'pro'): void {
    this.busy.set(true);
    this.subService.startTrial(planId).subscribe({
      next: () => {
        this.busy.set(false);
        this.notifications.show('14-day free trial activated!', 'success', 3000);
        this.loadOverview();
      },
      error: (err: Error) => {
        this.busy.set(false);
        this.notifications.show(err.message, 'error', 4000);
      },
    });
  }

  selectPlan(plan: StorvaPlan): void {
    if (plan.id === 'free') return;
    const ov = this.overview();
    if (!ov) return;

    const status = ov.subscription.status;
    // An expired plan can still read "active", so also require a live paid plan.
    const hasPaidPlan = ov.entitlements.effectivePlanId !== 'free';
    if (hasPaidPlan && (status === 'active' || status === 'past_due')) {
      this.busy.set(true);
      this.subService.changePlan(plan.id, this.interval()).subscribe({
        next: (res) => {
          if (res.applied === 'payment_required') {
            this.startCheckout(plan.id as Exclude<PlanId, 'free'>);
            return;
          }
          this.busy.set(false);
          this.notifications.show(
            `Plan change to ${plan.name} scheduled for next renewal.`,
            'success',
            3500,
          );
          this.loadOverview();
        },
        error: (err: Error) => {
          this.busy.set(false);
          this.notifications.show(err.message, 'error', 4000);
        },
      });
      return;
    }

    this.startCheckout(plan.id);
  }

  private startCheckout(planId: Exclude<PlanId, 'free'>): void {
    this.busy.set(true);
    this.subService.createCheckout(planId, this.interval()).subscribe({
      next: (session) => {
        if (session.isSimulatedTest) {
          this.pendingCheckout.set(session);
          this.busy.set(false);
          return;
        }
        this.openRazorpay(session);
      },
      error: (err: Error) => {
        this.busy.set(false);
        this.notifications.show(err.message, 'error', 4000);
      },
    });
  }

  private async openRazorpay(session: SubscriptionCheckoutSession): Promise<void> {
    try {
      const RazorpayCtor = await loadRazorpayCheckout();
      const rz = new RazorpayCtor({
        key: session.keyId,
        amount: session.amountPaise,
        currency: session.currency,
        name: 'STORVA',
        description: `${session.planName} Plan (${session.interval})`,
        order_id: session.gatewayOrderId,
        handler: (resp: {
          razorpay_order_id: string;
          razorpay_payment_id: string;
          razorpay_signature: string;
        }) => {
          this.verifySession(
            resp.razorpay_order_id,
            resp.razorpay_payment_id,
            resp.razorpay_signature,
          );
        },
        modal: {
          ondismiss: () => {
            this.busy.set(false);
          },
        },
      });
      rz.open();
    } catch (err) {
      this.busy.set(false);
      this.notifications.show(
        err instanceof Error ? err.message : 'Unable to open Razorpay checkout',
        'error',
        4000,
      );
    }
  }

  confirmSimulatedCheckout(): void {
    const s = this.pendingCheckout();
    if (!s || !s.testPaymentIdHint || !s.testSignatureHint) return;
    this.busy.set(true);
    this.verifySession(s.gatewayOrderId, s.testPaymentIdHint, s.testSignatureHint);
  }

  cancelSimulatedCheckout(): void {
    this.pendingCheckout.set(null);
  }

  private verifySession(orderId: string, paymentId: string, signature: string): void {
    this.subService
      .verifyPayment({
        razorpayOrderId: orderId,
        razorpayPaymentId: paymentId,
        razorpaySignature: signature,
      })
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.pendingCheckout.set(null);
          this.notifications.show('Subscription activated!', 'success', 3500);
          this.loadOverview();
        },
        error: (err: Error) => {
          this.busy.set(false);
          this.notifications.show(err.message, 'error', 4000);
        },
      });
  }

  cancelSubscription(): void {
    const trial = this.overview()?.subscription.status === 'trialing';
    const warning = trial
      ? 'Cancel your free trial? Paid features stop immediately.'
      : 'Cancel your subscription? Paid features stay until the current period ends.';
    if (!window.confirm(warning)) return;
    this.busy.set(true);
    this.subService.cancelSubscription().subscribe({
      next: () => {
        this.busy.set(false);
        this.notifications.show('Subscription cancellation scheduled.', 'success', 3500);
        this.loadOverview();
      },
      error: (err: Error) => {
        this.busy.set(false);
        this.notifications.show(err.message, 'error', 4000);
      },
    });
  }

  keepCurrentPlan(): void {
    const sub = this.overview()?.subscription;
    if (!sub || sub.planId === 'free') return;
    this.busy.set(true);
    this.subService.changePlan(sub.planId, sub.billingInterval).subscribe({
      next: () => {
        this.busy.set(false);
        this.notifications.show('Scheduled change removed.', 'success', 3500);
        this.loadOverview();
      },
      error: (err: Error) => {
        this.busy.set(false);
        this.notifications.show(err.message, 'error', 4000);
      },
    });
  }

  scheduledPlanName(): string {
    const ov = this.overview();
    const id = ov?.subscription.scheduledPlanId;
    return ov?.plans.find((p) => p.id === id)?.name ?? id ?? '';
  }

  isCurrentPlan(planId: PlanId): boolean {
    return this.overview()?.entitlements.effectivePlanId === planId;
  }
}
