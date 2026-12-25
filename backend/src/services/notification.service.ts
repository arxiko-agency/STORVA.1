import mongoose, { Types } from 'mongoose';
import {
  INotification,
  INotificationDelivery,
  INotificationPreference,
  NotificationDeliveryModel,
  NotificationKind,
  NotificationModel,
  NotificationPreferenceModel,
  TenantModel,
  UserModel,
} from '../models';
import { AppError } from '../utils/AppError';
import { escapeHtml, isEmailConfigured, sendTransactionalEmail } from '../utils/email';
import { requireTenantContext } from '../utils/tenantContext';

export interface NotificationPrefsInput {
  newOrderInApp?: boolean;
  orderAlerts?: boolean;
  lowStockInApp?: boolean;
  lowStockEmail?: boolean;
  lowStockThreshold?: number;
  customerEmailUpdates?: boolean;
}

async function getPrefsDoc(ownerId: string): Promise<INotificationPreference> {
  const ownerObjectId = new Types.ObjectId(ownerId);
  let prefs = await NotificationPreferenceModel.findOne({ ownerId: ownerObjectId }).exec();
  if (!prefs) {
    prefs = await NotificationPreferenceModel.create({ ownerId: ownerObjectId });
  }
  return prefs;
}

async function recordEmailDelivery(params: {
  tenantId: string;
  ownerId: string;
  kind: string;
  recipient: string;
  subject: string;
  html: string;
  text: string;
}): Promise<INotificationDelivery> {
  const tenantObjectId = new Types.ObjectId(params.tenantId);
  const ownerObjectId = new Types.ObjectId(params.ownerId);

  if (!isEmailConfigured()) {
    return NotificationDeliveryModel.create({
      tenantId: tenantObjectId,
      ownerId: ownerObjectId,
      channel: 'email',
      kind: params.kind,
      recipient: params.recipient,
      subject: params.subject.slice(0, 200),
      status: 'skipped',
      error: 'Email provider not configured (set BREVO_API_KEY or RESEND_API_KEY + MAIL_FROM)',
    });
  }

  try {
    await sendTransactionalEmail({
      to: params.recipient,
      subject: params.subject,
      html: params.html,
      text: params.text,
    });
    return NotificationDeliveryModel.create({
      tenantId: tenantObjectId,
      ownerId: ownerObjectId,
      channel: 'email',
      kind: params.kind,
      recipient: params.recipient,
      subject: params.subject.slice(0, 200),
      status: 'sent',
      sentAt: new Date(),
    });
  } catch (err) {
    return NotificationDeliveryModel.create({
      tenantId: tenantObjectId,
      ownerId: ownerObjectId,
      channel: 'email',
      kind: params.kind,
      recipient: params.recipient,
      subject: params.subject.slice(0, 200),
      status: 'failed',
      error: err instanceof Error ? err.message.slice(0, 300) : 'Email send failed',
    });
  }
}

/**
 * Records an in-app notification for a Store Owner (tenant-scoped) and optionally sends an email.
 * Safe no-op if MongoDB is disconnected during unit tests unless forceRun is true.
 */
export async function notifyOwnerEvent(params: {
  tenantId: string;
  ownerId?: string | null;
  kind: NotificationKind;
  title: string;
  body: string;
  link?: string;
  dedupeKey?: string;
  sendEmail?: boolean;
  emailSubject?: string;
  forceRun?: boolean;
}): Promise<INotification | null> {
  if (!params.forceRun && mongoose.connection.readyState !== 1) return null;
  if (!Types.ObjectId.isValid(params.tenantId)) return null;

  let ownerId = params.ownerId ? String(params.ownerId) : '';
  if (!ownerId || !Types.ObjectId.isValid(ownerId)) {
    const tenant = await TenantModel.findById(params.tenantId).select('ownerId ownerEmail').lean().exec();
    if (!tenant?.ownerId) return null;
    ownerId = String(tenant.ownerId);
  }

  const tenantObjectId = new Types.ObjectId(params.tenantId);
  const ownerObjectId = new Types.ObjectId(ownerId);

  const prefs = await NotificationPreferenceModel.findOne({ ownerId: ownerObjectId }).lean().exec();
  if (params.kind === 'new_order' && prefs?.newOrderInApp === false) return null;
  if (
    (params.kind === 'low_stock' || params.kind === 'out_of_stock') &&
    prefs?.lowStockInApp === false
  ) {
    return null;
  }

  if (params.dedupeKey) {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const existing = await NotificationModel.findOne({
      tenantId: tenantObjectId,
      dedupeKey: params.dedupeKey,
      createdAt: { $gte: since },
    })
      .lean()
      .exec();
    if (existing) return null;
  }

  const created = await NotificationModel.create({
    tenantId: tenantObjectId,
    ownerId: ownerObjectId,
    kind: params.kind,
    title: params.title.slice(0, 140),
    body: params.body.slice(0, 1000),
    link: params.link ?? '/notifications',
    dedupeKey: params.dedupeKey ?? null,
    readAt: null,
  });

  const shouldEmail =
    Boolean(params.sendEmail) &&
    (params.kind === 'new_order' ? prefs?.orderAlerts !== false : true) &&
    (params.kind === 'low_stock' || params.kind === 'out_of_stock'
      ? prefs?.lowStockEmail === true
      : true);

  if (shouldEmail) {
    const owner = await UserModel.findById(ownerObjectId).select('email').lean().exec();
    if (owner?.email) {
      const subject = params.emailSubject ?? params.title;
      const html = `<div style="font-family:Arial,sans-serif;max-width:560px"><h2>${escapeHtml(subject)}</h2><p style="white-space:pre-line">${escapeHtml(params.body)}</p></div>`;
      await recordEmailDelivery({
        tenantId: params.tenantId,
        ownerId,
        kind: params.kind,
        recipient: owner.email,
        subject,
        html,
        text: params.body,
      });
    }
  }

  return created;
}

/**
 * Dispatches an email update to a storefront customer on order confirmation or status updates.
 */
export async function notifyCustomerOrderEmail(params: {
  tenantId: string;
  ownerId?: string | null;
  customerEmail?: string | null;
  customerName?: string | null;
  orderNumber: string;
  statusLabel: string;
  storeName?: string | null;
  note?: string;
  forceRun?: boolean;
}): Promise<INotificationDelivery | null> {
  if (!params.forceRun && mongoose.connection.readyState !== 1) return null;
  if (!params.customerEmail || !Types.ObjectId.isValid(params.tenantId)) return null;

  let ownerId = params.ownerId ? String(params.ownerId) : '';
  let storeName = params.storeName?.trim() || 'STORVA Store';
  if (!ownerId || !Types.ObjectId.isValid(ownerId)) {
    const tenant = await TenantModel.findById(params.tenantId).select('ownerId name').lean().exec();
    if (!tenant?.ownerId) return null;
    ownerId = String(tenant.ownerId);
    if (!params.storeName) storeName = tenant.name;
  }

  const prefs = await NotificationPreferenceModel.findOne({
    ownerId: new Types.ObjectId(ownerId),
  })
    .lean()
    .exec();

  if (prefs?.customerEmailUpdates === false) return null;

  const subject = `Order ${params.orderNumber} — ${params.statusLabel} (${storeName})`;
  const text = `Hi ${params.customerName?.trim() || 'Customer'},\n\nYour order ${params.orderNumber} at ${storeName} is now ${params.statusLabel}.${params.note ? `\nNote: ${params.note}` : ''}\n\nThank you for shopping with ${storeName}.`;
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px"><h2>${escapeHtml(subject)}</h2><p style="white-space:pre-line">${escapeHtml(text)}</p></div>`;

  return recordEmailDelivery({
    tenantId: params.tenantId,
    ownerId,
    kind: 'customer_order_update',
    recipient: params.customerEmail.trim().toLowerCase(),
    subject,
    html,
    text,
  });
}

export async function listNotifications(
  ownerId: string,
  opts: { unreadOnly?: boolean; limit?: number } = {},
) {
  const { tenantId } = requireTenantContext();
  const tenantObjectId = new Types.ObjectId(tenantId);
  const ownerObjectId = new Types.ObjectId(ownerId);
  const limit = Math.min(100, Math.max(1, opts.limit ?? 50));

  const query: Record<string, unknown> = {
    tenantId: tenantObjectId,
    ownerId: ownerObjectId,
  };
  if (opts.unreadOnly) {
    query['readAt'] = null;
  }

  const [items, unreadCount] = await Promise.all([
    NotificationModel.find(query).sort({ createdAt: -1 }).limit(limit).exec(),
    NotificationModel.countDocuments({
      tenantId: tenantObjectId,
      ownerId: ownerObjectId,
      readAt: null,
    }),
  ]);

  return { items, unreadCount };
}

export async function markNotificationsRead(
  ownerId: string,
  ids?: string[],
): Promise<{ updated: number }> {
  const { tenantId } = requireTenantContext();
  const filter: Record<string, unknown> = {
    tenantId: new Types.ObjectId(tenantId),
    ownerId: new Types.ObjectId(ownerId),
    readAt: null,
  };

  if (ids && ids.length > 0) {
    for (const id of ids) {
      if (!Types.ObjectId.isValid(id)) {
        throw new AppError(`Invalid notification ID: ${id}`, 400, 'INVALID_NOTIFICATION_ID');
      }
    }
    filter['_id'] = { $in: ids.map((id) => new Types.ObjectId(id)) };
  }

  const res = await NotificationModel.updateMany(filter, {
    $set: { readAt: new Date() },
  }).exec();

  return { updated: res.modifiedCount };
}

export async function clearReadNotifications(ownerId: string): Promise<{ deleted: number }> {
  const { tenantId } = requireTenantContext();
  const res = await NotificationModel.deleteMany({
    tenantId: new Types.ObjectId(tenantId),
    ownerId: new Types.ObjectId(ownerId),
    readAt: { $ne: null },
  }).exec();

  return { deleted: res.deletedCount };
}

export async function getNotificationPreferences(ownerId: string) {
  const prefs = await getPrefsDoc(ownerId);
  return {
    prefs,
    emailConfigured: isEmailConfigured(),
  };
}

export async function updateNotificationPreferences(
  ownerId: string,
  input: NotificationPrefsInput,
): Promise<INotificationPreference> {
  const prefs = await getPrefsDoc(ownerId);
  if (input.newOrderInApp !== undefined) prefs.newOrderInApp = input.newOrderInApp;
  if (input.orderAlerts !== undefined) prefs.orderAlerts = input.orderAlerts;
  if (input.lowStockInApp !== undefined) prefs.lowStockInApp = input.lowStockInApp;
  if (input.lowStockEmail !== undefined) prefs.lowStockEmail = input.lowStockEmail;
  if (input.lowStockThreshold !== undefined) prefs.lowStockThreshold = input.lowStockThreshold;
  if (input.customerEmailUpdates !== undefined) {
    prefs.customerEmailUpdates = input.customerEmailUpdates;
  }
  await prefs.save();
  return prefs;
}

export async function listNotificationDeliveries(ownerId: string) {
  const { tenantId } = requireTenantContext();
  return NotificationDeliveryModel.find({
    tenantId: new Types.ObjectId(tenantId),
    ownerId: new Types.ObjectId(ownerId),
  })
    .sort({ createdAt: -1 })
    .limit(100)
    .exec();
}
