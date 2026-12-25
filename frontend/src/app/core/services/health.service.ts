import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { HealthStatus } from '../models/api-response.model';
import { ApiService } from './api.service';

@Injectable({
  providedIn: 'root',
})
export class HealthService {
  private readonly api = inject(ApiService);

  getHealth(): Observable<HealthStatus> {
    return this.api.get<HealthStatus>('/health').pipe(map((res) => res.data));
  }
}
