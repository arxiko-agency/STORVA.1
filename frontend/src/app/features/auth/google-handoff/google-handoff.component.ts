import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, inject, NgZone, signal, ViewChild } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { environment } from '../../../../environments/environment';
import { renderGoogleButton } from '../../../core/auth/google-identity';
import { ROOT_DOMAIN } from '../../../core/routing/store-host';
import { AuthService } from '../../../core/services/auth.service';

/** Central Google sign-in on storva.online for every `<store>.storva.online`. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-google-handoff',
  standalone: true,
  templateUrl: './google-handoff.component.html',
  styleUrl: '../login/login.component.css',
})
export class GoogleHandoffComponent implements AfterViewInit {
  private readonly zone = inject(NgZone);
  private readonly auth = inject(AuthService);
  private readonly params = inject(ActivatedRoute).snapshot.queryParamMap;

  @ViewChild('googleBtnHost') googleBtnHost?: ElementRef<HTMLDivElement>;

  private readonly store = (this.params.get('store') ?? '').toLowerCase();
  private readonly state = this.params.get('state') ?? '';
  private readonly challenge = this.params.get('challenge') ?? '';

  readonly valid =
    /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(this.store) &&
    [this.state, this.challenge].every((v) => /^[A-Za-z0-9_-]{43}$/.test(v));
  readonly storeHost = `${this.store}.${ROOT_DOMAIN}`;
  readonly configured = Boolean(environment.googleClientId);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  ngAfterViewInit(): void {
    if (!this.valid || !this.configured || !this.googleBtnHost) return;
    renderGoogleButton(
      this.googleBtnHost.nativeElement,
      (idToken) => this.zone.run(() => this.handoff(idToken)),
      this.challenge,
    ).catch((err: Error) => this.error.set(err.message));
  }

  private handoff(idToken: string): void {
    this.loading.set(true);
    this.error.set(null);
    this.auth
      .createStoreHandoff({ idToken, storeSlug: this.store, codeChallenge: this.challenge, state: this.state })
      .subscribe({
        next: (url) => window.location.replace(url),
        error: (err: Error) => {
          this.error.set(err.message);
          this.loading.set(false);
        },
      });
  }
}
