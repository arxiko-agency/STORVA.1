import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, switchMap, throwError } from 'rxjs';
import { AuthService } from '../services/auth.service';

export const apiErrorInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  const fail = (error: HttpErrorResponse) => {
    const apiMessage = error.error?.error?.message;
    const message =
      typeof apiMessage === 'string' && apiMessage.length > 0
        ? apiMessage
        : error.message || 'Network or server error';
    return throwError(() => new Error(message));
  };

  const signOut = () => {
    auth.clearSession();
    void router.navigate(['/login']);
  };

  return next(req).pipe(
    catchError((error: HttpErrorResponse) => {
      const isSessionCall = /\/auth\/(google|handoff|exchange|refresh|logout)/.test(req.url);
      if (error.status !== 401 || isSessionCall) return fail(error);

      return auth.refreshSession().pipe(
        switchMap((ok) => {
          if (!ok) {
            signOut();
            return fail(error);
          }
          const retry = req.clone({
            setHeaders: { Authorization: `Bearer ${auth.accessToken()}` },
          });
          return next(retry).pipe(
            catchError((retryError: HttpErrorResponse) => {
              if (retryError.status === 401) signOut();
              return fail(retryError);
            }),
          );
        }),
      );
    }),
  );
};
