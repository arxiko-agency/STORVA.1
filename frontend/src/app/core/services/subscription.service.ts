import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import {
  BillingInterval,
  PlanId,
  StorvaPlan,
  SubscriptionCheckoutSession,
  SubscriptionOverview,
  SubscriptionRecord,
} from '../models/subscription.model';
import { ApiService } from './api.service';

@Injectable({
  providedIn: 'root',
})
export class SubscriptionService {
  private readonly api = inject(ApiService);

  getPlans(): Observable<StorvaPlan[]> {
    return this.api.get<StorvaPlan[]>('/subscriptions/plans').pipe(map((res) => res.data));
  }

  getOverview(): Observable<SubscriptionOverview> {
    return this.api
      .get<SubscriptionOverview>('/subscriptions/current')
      .pipe(map((res) => res.data));
  }

  startTrial(planId: 'growth' | 'pro'): Observable<SubscriptionRecord> {
    return this.api
      .post<SubscriptionRecord>('/subscriptions/trial', { planId })
      .pipe(map((res) => res.data));
  }

  createCheckout(
    planId: Exclude<PlanId, 'free'>,
    interval: BillingInterval,
  ): Observable<SubscriptionCheckoutSession> {
    return this.api
      .post<SubscriptionCheckoutSession>('/subscriptions/checkout', { planId, interval })
      .pipe(map((res) => res.data));
  }

  verifyPayment(payload: {
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  }): Observable<SubscriptionRecord> {
    return this.api
      .post<SubscriptionRecord>('/subscriptions/verify', payload)
      .pipe(map((res) => res.data));
  }

  changePlan(
    planId: Exclude<PlanId, 'free'>,
    interval: BillingInterval,
  ): Observable<{ applied: 'payment_required' | 'renewal'; subscription: SubscriptionRecord }> {
    return this.api
      .post<{ applied: 'payment_required' | 'renewal'; subscription: SubscriptionRecord }>(
        '/subscriptions/change-plan',
        { planId, interval },
      )
      .pipe(map((res) => res.data));
  }

  cancelSubscription(): Observable<SubscriptionRecord> {
    return this.api
      .post<SubscriptionRecord>('/subscriptions/cancel', {})
      .pipe(map((res) => res.data));
  }
}
