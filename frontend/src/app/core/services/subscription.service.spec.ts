import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { SubscriptionService } from './subscription.service';

describe('SubscriptionService', () => {
  let service: SubscriptionService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(SubscriptionService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('fetches plans and starts a 14-day trial', () => {
    service.getPlans().subscribe((plans) => {
      expect(plans.length).toBe(4);
    });

    const plansReq = httpMock.expectOne(`${environment.apiBaseUrl}/subscriptions/plans`);
    expect(plansReq.request.method).toBe('GET');
    plansReq.flush({
      success: true,
      data: [{ id: 'free' }, { id: 'growth' }, { id: 'pro' }, { id: 'enterprise' }],
    });

    service.startTrial('growth').subscribe((sub) => {
      expect(sub.status).toBe('trialing');
    });

    const trialReq = httpMock.expectOne(`${environment.apiBaseUrl}/subscriptions/trial`);
    expect(trialReq.request.method).toBe('POST');
    trialReq.flush({ success: true, data: { id: 's1', planId: 'growth', status: 'trialing' } });
  });
});
