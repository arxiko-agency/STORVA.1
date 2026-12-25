import { Types } from 'mongoose';
import {
  ITenant,
  TenantModel,
  TenantPlan,
  TenantStatus,
  UserModel,
  UserRole,
} from '../models';
import { AppError } from '../utils/AppError';
import { notifyOwnerEvent } from './notification.service';
import {
  buildStoreDomain,
  normalizeStoreSlug,
  validateStoreSlug,
} from '../utils/storeDomain';

export interface CreateStoreInput {
  ownerId: string;
  ownerEmail: string;
  name: string;
  slug: string;
  description?: string;
  logoUrl?: string;
  contactEmail?: string;
  contactPhone?: string;
  plan?: TenantPlan;
  settings?: Partial<ITenant['settings']>;
}

export interface UpdateStoreInput {
  name?: string;
  slug?: string;
  description?: string;
  logoUrl?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  settings?: Partial<ITenant['settings']>;
}

export function serializeStore(tenant: ITenant) {
  const json = tenant.toJSON() as Record<string, unknown>;
  const slug = String(json['slug'] ?? tenant.slug);
  const { domain, storeUrl } = buildStoreDomain(slug);
  return {
    ...json,
    domain: json['domain'] ?? domain,
    storeUrl,
  };
}

/**
 * Checks whether a store name and domain slug are valid and available.
 */
export async function checkStoreAvailability(params: { name?: string; slug?: string }) {
  let nameAvailable = true;
  let slugAvailable = true;
  let normalizedSlug: string | null = null;
  let previewUrl: string | null = null;

  if (params.name && params.name.trim().length >= 2) {
    const nameLower = params.name.trim().toLowerCase();
    const existingName = await TenantModel.findOne({ nameLower }).lean();
    nameAvailable = !existingName;
  }

  if (params.slug && params.slug.trim().length > 0) {
    const candidate = validateStoreSlug(normalizeStoreSlug(params.slug));
    normalizedSlug = candidate;
    previewUrl = buildStoreDomain(candidate).storeUrl;
    const existingSlug = await TenantModel.findOne({ slug: candidate }).lean();
    slugAvailable = !existingSlug;
  }

  return {
    nameAvailable,
    slugAvailable,
    slug: normalizedSlug,
    storeUrl: previewUrl,
  };
}

/**
 * Creates a new store and connects it to its authenticated owner.
 */
export async function createStore(input: CreateStoreInput) {
  const name = input.name.trim();
  const nameLower = name.toLowerCase();
  const slug = validateStoreSlug(input.slug);
  const { domain } = buildStoreDomain(slug);

  const existing = await TenantModel.findOne({
    $or: [{ slug }, { domain }, { nameLower }],
  }).lean();

  if (existing) {
    if (existing.nameLower === nameLower) {
      throw new AppError(`Store name "${name}" is already in use`, 409, 'STORE_NAME_EXISTS');
    }
    throw new AppError(`Store domain "${domain}" is already registered`, 409, 'SLUG_ALREADY_EXISTS');
  }

  const tenant = await TenantModel.create({
    ownerId: new Types.ObjectId(input.ownerId),
    name,
    nameLower,
    slug,
    domain,
    description: input.description?.trim() ?? '',
    logoUrl: input.logoUrl?.trim() || null,
    ownerEmail: input.ownerEmail.trim().toLowerCase(),
    contactEmail: input.contactEmail?.trim().toLowerCase() || input.ownerEmail.trim().toLowerCase(),
    contactPhone: input.contactPhone?.trim() || null,
    plan: input.plan ?? 'free',
    status: 'active',
    settings: {
      timezone: input.settings?.timezone ?? 'Asia/Kolkata',
      currency: input.settings?.currency ?? 'INR',
      legalBusinessName: input.settings?.legalBusinessName ?? null,
      gstin: input.settings?.gstin ?? null,
      addressLine1: input.settings?.addressLine1 ?? null,
      city: input.settings?.city ?? null,
      state: input.settings?.state ?? null,
      postalCode: input.settings?.postalCode ?? null,
      country: input.settings?.country ?? 'India',
      showPhone: input.settings?.showPhone ?? false,
      whatsappNumber: input.settings?.whatsappNumber || null,
      showAddress: input.settings?.showAddress ?? false,
    },
  });

  // Link primary tenantId on the owner user if not already set
  await UserModel.updateOne(
    { _id: input.ownerId, tenantId: null },
    { $set: { tenantId: tenant._id } },
  );

  return serializeStore(tenant);
}

/**
 * Lists stores owned by the authenticated store owner.
 */
export async function listOwnerStores(ownerId: string) {
  const stores = await TenantModel.find({ ownerId: new Types.ObjectId(ownerId) })
    .sort({ createdAt: -1 })
    .exec();
  return stores.map(serializeStore);
}

/**
 * Lists all stores on the platform (Super Admin only).
 */
export async function listAllStores(statusFilter?: TenantStatus) {
  const query = statusFilter ? { status: statusFilter } : {};
  const stores = await TenantModel.find(query).sort({ createdAt: -1 }).exec();
  return stores.map(serializeStore);
}

/**
 * Loads a store and verifies ownership (unless caller is super_admin).
 */
export async function getAuthorizedStore(
  storeId: string,
  actor: { userId: string; role: UserRole },
): Promise<ITenant> {
  if (!Types.ObjectId.isValid(storeId)) {
    throw new AppError('Invalid store identifier', 400, 'INVALID_STORE_ID');
  }

  const store = await TenantModel.findById(storeId);
  if (!store) {
    throw new AppError('Store not found', 404, 'TENANT_NOT_FOUND');
  }

  if (actor.role !== 'super_admin' && String(store.ownerId) !== actor.userId) {
    throw new AppError(
      'You are not authorized to access this store',
      403,
      'CROSS_TENANT_ACCESS_DENIED',
    );
  }

  return store;
}

/**
 * Updates store profile, domain slug, and business settings.
 */
export async function updateStore(
  storeId: string,
  actor: { userId: string; role: UserRole },
  updates: UpdateStoreInput,
) {
  const store = await getAuthorizedStore(storeId, actor);

  if (updates.name !== undefined) {
    const nextName = updates.name.trim();
    const nextNameLower = nextName.toLowerCase();
    const conflict = await TenantModel.findOne({
      nameLower: nextNameLower,
      _id: { $ne: store._id },
    }).lean();
    if (conflict) {
      throw new AppError(`Store name "${nextName}" is already in use`, 409, 'STORE_NAME_EXISTS');
    }
    store.name = nextName;
    store.nameLower = nextNameLower;
  }

  if (updates.slug !== undefined) {
    const nextSlug = validateStoreSlug(updates.slug);
    const { domain } = buildStoreDomain(nextSlug);
    const conflict = await TenantModel.findOne({
      $or: [{ slug: nextSlug }, { domain }],
      _id: { $ne: store._id },
    }).lean();
    if (conflict) {
      throw new AppError(`Store domain "${domain}" is already registered`, 409, 'SLUG_ALREADY_EXISTS');
    }
    store.slug = nextSlug;
    store.domain = domain;
  }

  if (updates.description !== undefined) store.description = updates.description.trim();
  if (updates.logoUrl !== undefined) store.logoUrl = updates.logoUrl?.trim() || null;
  if (updates.contactEmail !== undefined) {
    store.contactEmail = updates.contactEmail?.trim().toLowerCase() || null;
  }
  if (updates.contactPhone !== undefined) {
    store.contactPhone = updates.contactPhone?.trim() || null;
  }

  if (updates.settings) {
    store.settings = {
      ...store.settings,
      ...updates.settings,
    };
  }

  await store.save();
  return serializeStore(store);
}

/**
 * Updates store status.
 * Store owners may toggle active/inactive on non-suspended stores;
 * only Super Admins may suspend stores or reactivate suspended stores.
 */
export async function updateStoreStatus(
  storeId: string,
  actor: { userId: string; role: UserRole },
  nextStatus: TenantStatus,
) {
  const store = await getAuthorizedStore(storeId, actor);

  if (actor.role !== 'super_admin') {
    if (nextStatus === 'suspended') {
      throw new AppError(
        'Only Super Admins can suspend a store',
        403,
        'FORBIDDEN',
      );
    }
    if (store.status === 'suspended') {
      throw new AppError(
        'Suspended stores can only be reactivated by a Super Admin',
        403,
        'TENANT_SUSPENDED',
      );
    }
  }

  store.status = nextStatus;
  await store.save();
  void notifyOwnerEvent({
    tenantId: String(store._id),
    ownerId: store.ownerId ? String(store.ownerId) : null,
    kind: 'store_activity',
    title: `Store status changed to ${nextStatus}`,
    body: `Store "${store.name}" status was updated to ${nextStatus}.`,
    link: '/stores',
  }).catch(() => undefined);
  return serializeStore(store);
}
