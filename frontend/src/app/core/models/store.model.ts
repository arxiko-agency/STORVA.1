export type StorePlan = 'free' | 'starter' | 'pro' | 'enterprise';
export type StoreStatus = 'trial' | 'active' | 'inactive' | 'suspended';

export interface StoreSettings {
  timezone: string;
  currency: string;
  legalBusinessName?: string | null;
  gstin?: string | null;
  addressLine1?: string | null;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
  country?: string | null;
  showPhone: boolean;
  whatsappNumber?: string | null;
  showAddress: boolean;
  shippingFee?: number;
  freeShippingAbove?: number | null;
  gstEnabled?: boolean;
  pricesIncludeGst?: boolean;
  gstRate?: number;
  invoicePrefix?: string;
  codEnabled?: boolean;
  onlinePaymentsEnabled?: boolean;
  cartReminderEnabled?: boolean;
  cartReminderDelayHours?: number;
  shippingZones?: ShippingZone[];
  shippingMethods?: ShippingMethod[];
}

export interface ShippingZone {
  state: string;
  rate: number | null;
  cod: boolean;
  deliver: boolean;
}

export interface ShippingMethod {
  id: string;
  name: string;
  rate: number;
  estimatedDays?: string;
  enabled: boolean;
}

export interface StoreRecord {
  id: string;
  ownerId: string | null;
  name: string;
  slug: string;
  domain: string;
  storeUrl: string;
  logoUrl?: string | null;
  description?: string | null;
  ownerEmail: string;
  contactEmail?: string | null;
  contactPhone?: string | null;
  plan: StorePlan;
  status: StoreStatus;
  settings: StoreSettings;
  createdAt: string;
  updatedAt: string;
}

export interface StoreAvailability {
  nameAvailable: boolean;
  slugAvailable: boolean;
  slug: string | null;
  storeUrl: string | null;
}

export interface CreateStorePayload {
  name: string;
  slug: string;
  description?: string;
  logoUrl?: string;
  contactEmail?: string;
  contactPhone?: string;
  settings?: Partial<StoreSettings>;
}

export interface UpdateStorePayload {
  name?: string;
  slug?: string;
  description?: string;
  logoUrl?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  settings?: Partial<StoreSettings>;
}
