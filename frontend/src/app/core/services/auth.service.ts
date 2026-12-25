import { computed, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, finalize, map, Observable, of, shareReplay, tap } from 'rxjs';
import {
  AuthSessionResponse,
  AuthUser,
  UpdateProfilePayload,
  UserRole,
} from '../models/auth.model';
import { ApiService } from './api.service';

const TOKEN_STORAGE_KEY = 'storva_access_token';
const USER_STORAGE_KEY = 'storva_user';

@Injectable({
  providedIn: 'root',
})
export class AuthService {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);

  readonly user = signal<AuthUser | null>(this.loadStoredUser());
  readonly accessToken = signal<string | null>(this.loadStoredToken());
  readonly isAuthenticated = computed(() => Boolean(this.user() && this.accessToken()));

  private loadStoredToken(): string | null {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(TOKEN_STORAGE_KEY) : null;
  }

  private loadStoredUser(): AuthUser | null {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(USER_STORAGE_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as AuthUser;
    } catch {
      return null;
    }
  }

  private setSession(session: AuthSessionResponse): void {
    this.accessToken.set(session.accessToken);
    this.user.set(session.user);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(TOKEN_STORAGE_KEY, session.accessToken);
      localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(session.user));
    }
  }

  clearSession(): void {
    this.accessToken.set(null);
    this.user.set(null);
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      localStorage.removeItem(USER_STORAGE_KEY);
    }
  }

  hasRole(...roles: UserRole[]): boolean {
    const current = this.user();
    return Boolean(current && roles.includes(current.role));
  }

  loginWithGoogle(idToken: string, storeSlug?: string): Observable<AuthUser> {
    return this.api.post<AuthSessionResponse>('/auth/google', { idToken, storeSlug }).pipe(
      tap((res) => this.setSession(res.data)),
      map((res) => res.data.user),
    );
  }

  /** On storva.online: trade a Google ID token for a one-time redirect to the store. */
  createStoreHandoff(payload: {
    idToken: string;
    storeSlug: string;
    codeChallenge: string;
    state: string;
  }): Observable<string> {
    return this.api
      .post<{ redirectUrl: string }>('/auth/handoff', payload)
      .pipe(map((res) => res.data.redirectUrl));
  }

  /** On the store host: trade the one-time code for a session. */
  exchangeHandoff(code: string, codeVerifier: string): Observable<AuthUser> {
    return this.api.post<AuthSessionResponse>('/auth/exchange', { code, codeVerifier }).pipe(
      tap((res) => this.setSession(res.data)),
      map((res) => res.data.user),
    );
  }

  private refresh$: Observable<boolean> | null = null;

  /** Shared so parallel 401s rotate the refresh token only once. */
  refreshSession(): Observable<boolean> {
    this.refresh$ ??= this.api.post<AuthSessionResponse>('/auth/refresh', {}).pipe(
      tap((res) => this.setSession(res.data)),
      map(() => true),
      catchError(() => {
        this.clearSession();
        return of(false);
      }),
      finalize(() => (this.refresh$ = null)),
      shareReplay(1),
    );
    return this.refresh$;
  }

  fetchMe(): Observable<AuthUser> {
    return this.api.get<AuthUser>('/auth/me').pipe(
      tap((res) => {
        this.user.set(res.data);
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(res.data));
        }
      }),
      map((res) => res.data),
    );
  }

  updateProfile(payload: UpdateProfilePayload): Observable<AuthUser> {
    return this.api.patch<AuthUser>('/auth/me', payload).pipe(
      tap((res) => {
        this.user.set(res.data);
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(res.data));
        }
      }),
      map((res) => res.data),
    );
  }

  logout(): void {
    this.api.post<{ loggedOut: boolean }>('/auth/logout', {}).subscribe({
      complete: () => {
        this.clearSession();
        void this.router.navigate(['/login']);
      },
      error: () => {
        this.clearSession();
        void this.router.navigate(['/login']);
      },
    });
  }
}
