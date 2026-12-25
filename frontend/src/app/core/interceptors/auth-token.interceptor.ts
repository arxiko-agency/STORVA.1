import { HttpInterceptorFn } from '@angular/common/http';

/**
 * Attaches bearer token to outgoing API requests when present.
 * Auth token storage will be wired in the authentication module.
 */
export const authTokenInterceptor: HttpInterceptorFn = (req, next) => {
  const token =
    typeof localStorage !== 'undefined' ? localStorage.getItem('storva_access_token') : null;
  if (!token) {
    return next(req);
  }

  const authorizedReq = req.clone({
    setHeaders: {
      Authorization: `Bearer ${token}`,
    },
  });

  return next(authorizedReq);
};
