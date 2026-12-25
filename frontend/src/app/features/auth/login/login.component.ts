import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, AfterViewInit, Component, ElementRef, HostListener, inject, NgZone, signal, ViewChild } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { renderGoogleButton } from '../../../core/auth/google-identity';
import { startStoreSignIn, takePendingSignIn } from '../../../core/auth/store-handoff';
import { environment } from '../../../../environments/environment';
import { AuthService } from '../../../core/services/auth.service';
import { NotificationService } from '../../../core/services/notification.service';
import { getStoreSlugFromHost } from '../../../core/routing/store-host';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, RouterLink],
  templateUrl: './login.component.html',
  styleUrl: './login.component.css',
})
export class LoginComponent implements AfterViewInit {
  private readonly zone = inject(NgZone);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly notifications = inject(NotificationService);

  @ViewChild('googleBtnHost') googleBtnHost?: ElementRef<HTMLDivElement>;

  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  /** Google blocks sign-in inside in-app browsers. */
  readonly inAppBrowser = /Instagram|FBAN|FBAV|Line\/|; wv\)/i.test(navigator.userAgent);
  readonly googleConfigured = Boolean(environment.googleClientId);
  /** Set on a store subdomain; otherwise customers arrive as /login?store=shop-slug */
  private readonly hostStore = getStoreSlugFromHost();
  private readonly storeSlug =
    this.hostStore ?? (this.route.snapshot.queryParamMap.get('store') || undefined);

  /** Store hosts are not Google origins: they send the shopper to storva.online instead. */
  readonly onStoreHost = Boolean(this.hostStore);

  ngAfterViewInit(): void {
    if (this.hostStore) {
      this.finishStoreSignIn();
      return;
    }
    if (!this.googleConfigured || !this.googleBtnHost) return;
    renderGoogleButton(this.googleBtnHost.nativeElement, (idToken) =>
      this.zone.run(() => {
        this.loading.set(true);
        this.error.set(null);
        this.auth.loginWithGoogle(idToken, this.storeSlug).subscribe({
          next: () => this.onLoginSuccess(this.route.snapshot.queryParamMap.get('redirect')),
          error: (err: Error) => this.fail(err.message),
        });
      }),
    ).catch((err: Error) => this.fail(err.message));
  }

  /** The browser's Back button can restore this page with the button still disabled. */
  @HostListener('window:pageshow', ['$event'])
  onPageShow(event: PageTransitionEvent): void {
    if (event.persisted) this.loading.set(false);
  }

  async continueWithGoogle(): Promise<void> {
    if (!this.hostStore) return;
    this.loading.set(true);
    try {
      window.location.assign(
        await startStoreSignIn(this.hostStore, this.route.snapshot.queryParamMap.get('redirect')),
      );
    } catch {
      this.fail('Could not start sign-in. Please try again in your browser.');
    }
  }

  /** Handles the return from storva.online: /login#code=...&state=... */
  private finishStoreSignIn(): void {
    const params = new URLSearchParams(this.route.snapshot.fragment ?? '');
    const code = params.get('code');
    if (!code) return;
    history.replaceState(history.state, '', window.location.pathname);

    const pending = takePendingSignIn(params.get('state') ?? '');
    if (!pending) {
      this.fail('Sign-in link expired. Please try again.');
      return;
    }
    this.loading.set(true);
    this.auth.exchangeHandoff(code, pending.codeVerifier).subscribe({
      next: () => this.onLoginSuccess(pending.redirect),
      error: (err: Error) => this.fail(err.message),
    });
  }

  private fail(message: string): void {
    this.error.set(message);
    this.loading.set(false);
  }

  private onLoginSuccess(requested: string | null): void {
    this.loading.set(false);
    this.notifications.show('Signed in to STORVA', 'success', 2500);
    const redirect = requested ||
      (this.hostStore
        ? '/'
        : this.auth.hasRole('customer') && this.storeSlug
          ? `/shop/${this.storeSlug}`
          : this.auth.hasRole('customer')
            ? '/dashboard'
            : this.auth.hasRole('super_admin')
              ? '/dashboard'
              : '/start');
    void this.router.navigateByUrl(redirect);
  }
}
