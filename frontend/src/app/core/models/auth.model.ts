export type UserRole = 'super_admin' | 'store_owner' | 'customer';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  tenantId: string | null;
  authProvider: 'local' | 'google';
}

export interface AuthSessionResponse {
  accessToken: string;
  user: AuthUser;
}

export interface UpdateProfilePayload {
  fullName: string;
}
