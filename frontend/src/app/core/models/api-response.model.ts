export interface ApiMeta {
  timestamp: string;
}

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  meta?: ApiMeta;
}

export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
  };
}

export interface HealthStatus {
  service: string;
  status: string;
  environment: string;
  uptimeSeconds: number;
  database: {
    engine: string;
    odm: string;
    state: string;
    connected: boolean;
  };
}
