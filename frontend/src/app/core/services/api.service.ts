import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiSuccessResponse } from '../models/api-response.model';

@Injectable({
  providedIn: 'root',
})
export class ApiService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = environment.apiBaseUrl;

  get<T>(
    path: string,
    params?: Record<string, string | number | boolean>,
  ): Observable<ApiSuccessResponse<T>> {
    let httpParams = new HttpParams();
    if (params) {
      for (const [key, value] of Object.entries(params)) {
        httpParams = httpParams.set(key, String(value));
      }
    }
    return this.http.get<ApiSuccessResponse<T>>(`${this.baseUrl}${path}`, {
      params: httpParams,
      withCredentials: true,
    });
  }

  post<T>(path: string, body: unknown): Observable<ApiSuccessResponse<T>> {
    return this.http.post<ApiSuccessResponse<T>>(`${this.baseUrl}${path}`, body, {
      withCredentials: true,
    });
  }

  put<T>(path: string, body: unknown): Observable<ApiSuccessResponse<T>> {
    return this.http.put<ApiSuccessResponse<T>>(`${this.baseUrl}${path}`, body, {
      withCredentials: true,
    });
  }

  patch<T>(path: string, body: unknown): Observable<ApiSuccessResponse<T>> {
    return this.http.patch<ApiSuccessResponse<T>>(`${this.baseUrl}${path}`, body, {
      withCredentials: true,
    });
  }

  delete<T>(path: string): Observable<ApiSuccessResponse<T>> {
    return this.http.delete<ApiSuccessResponse<T>>(`${this.baseUrl}${path}`, {
      withCredentials: true,
    });
  }
}
