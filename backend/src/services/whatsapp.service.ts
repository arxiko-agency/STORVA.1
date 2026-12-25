import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { env } from '../config/env';
import { MAX_IMAGE_SIZE_BYTES, UPLOAD_ROOT_DIR } from '../config/upload';
import { SubscriptionModel, TenantModel } from '../models';
import { WhatsAppLinkModel, WhatsAppMessageModel } from '../models/WhatsApp.model';
import { AppError } from '../utils/AppError';
import { runWithTenantContext } from '../utils/tenantContext';
import { generate } from './ai.service';
import { createProduct } from './product.service';
import { buildEntitlements } from './subscription.service';

export type Lang = 'en' | 'ml' | 'manglish';
export interface IncomingMessage {
  id: string;
  from: string;
  type: string;
  text?: { body: string };
  image?: { id: string; caption?: string };
}

const R = {
  linked: {
    en: 'Your number is linked. Send a product photo with the price as the caption.',
    ml: 'നമ്പർ ബന്ധിപ്പിച്ചു. വില caption ആയി ചേർത്ത് product ഫോട്ടോ അയക്കൂ.',
    manglish: 'Number link aayi. Price caption aayi cherthu product photo ayakku.',
  },
  unknown: {
    en: 'This number is not linked to a store. Get a code in STORVA Settings and send: LINK <code>',
    ml: 'ഈ നമ്പർ ഒരു store-മായും ബന്ധിപ്പിച്ചിട്ടില്ല. STORVA Settings-ൽ നിന്ന് code എടുത്ത് LINK <code> എന്ന് അയക്കൂ.',
    manglish: 'Ee number oru store-ilum link alla. STORVA Settings-il ninnu code eduthu LINK <code> ayakku.',
  },
  paid: {
    en: 'WhatsApp product upload needs a paid plan.',
    ml: 'WhatsApp വഴി product ചേർക്കാൻ paid plan വേണം.',
    manglish: 'WhatsApp upload-nu paid plan venam.',
  },
  needPrice: {
    en: 'What is the price? Send only the number.',
    ml: 'വില എത്രയാണ്? നമ്പർ മാത്രം അയക്കൂ.',
    manglish: 'Price ethra? Number mathram ayakku.',
  },
  confirm: {
    en: 'Reply YES to publish or NO to cancel.',
    ml: 'Publish ചെയ്യാൻ YES, ഒഴിവാക്കാൻ NO അയക്കൂ.',
    manglish: 'Publish cheyyan YES, venda enkil NO ayakku.',
  },
  published: { en: 'Published:', ml: 'Publish ചെയ്തു:', manglish: 'Publish aayi:' },
  cancelled: { en: 'Cancelled.', ml: 'ഒഴിവാക്കി.', manglish: 'Cancel cheythu.' },
  help: {
    en: 'Send a product photo with the price as the caption.',
    ml: 'വില caption ആയി ചേർത്ത് product ഫോട്ടോ അയക്കൂ.',
    manglish: 'Price caption aayi cherthu product photo ayakku.',
  },
  failed: { en: 'That did not work:', ml: 'അത് നടന്നില്ല:', manglish: 'Athu nadannilla:' },
} satisfies Record<string, Record<Lang, string>>;

const YES = /^(yes|y|ok|okay|publish|sheri|seri|athe|ശരി|അതെ)$/i;
const NO = /^(no|n|cancel|venda|vendaa|വേണ്ട)$/i;

export function detectLang(text: string, fallback: Lang = 'en'): Lang {
  if (/[\u0D00-\u0D7F]/.test(text)) return 'ml';
  if (/\b(aanu|venda|sheri|seri|athe|ayakku|ethra|vila|cheyyu|enik|ente)\b/i.test(text)) return 'manglish';
  return fallback;
}

export function parsePrice(text: string): number | null {
  const m = /^\s*(?:(?:price|vila|rs\.?|₹)\s*[:-]?\s*)?(\d{1,7}(?:\.\d{1,2})?)\s*(?:\/-|rs\.?|rupees)?\s*$/i.exec(
    text.replace(/,/g, ''),
  );
  return m && Number(m[1]) > 0 ? Number(m[1]) : null;
}

export function validSignature(raw: Buffer, header: string | undefined): boolean {
  if (!env.WHATSAPP_APP_SECRET || !header) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', env.WHATSAPP_APP_SECRET).update(raw).digest('hex');
  return header.length === expected.length && crypto.timingSafeEqual(Buffer.from(header), Buffer.from(expected));
}

const graph = () => `https://graph.facebook.com/${env.WHATSAPP_GRAPH_VERSION}`;
const auth = () => ({ authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}` });

async function send(to: string, body: string): Promise<void> {
  try {
    const res = await fetch(`${graph()}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: 'POST',
      headers: { ...auth(), 'content-type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body } }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) console.error('[STORVA WA] send failed', res.status);
  } catch (err) {
    console.error('[STORVA WA] send failed', err instanceof Error ? err.message : err);
  }
}

async function downloadImage(mediaId: string): Promise<{ mimeType: string; data: Buffer }> {
  const meta = await fetch(`${graph()}/${mediaId}`, { headers: auth(), signal: AbortSignal.timeout(15_000) });
  if (!meta.ok) throw new AppError('Could not download the photo', 502, 'WA_MEDIA');
  const info = (await meta.json()) as { url: string; mime_type: string; file_size?: number };
  if (!['image/jpeg', 'image/png'].includes(info.mime_type) || (info.file_size ?? 0) > MAX_IMAGE_SIZE_BYTES) {
    throw new AppError('Send a JPG or PNG photo under 5 MB', 400, 'WA_MEDIA');
  }
  const file = await fetch(info.url, { headers: auth(), signal: AbortSignal.timeout(30_000) });
  const data = Buffer.from(await file.arrayBuffer());
  if (!file.ok || data.length > MAX_IMAGE_SIZE_BYTES) throw new AppError('Could not download the photo', 502, 'WA_MEDIA');
  return { mimeType: info.mime_type, data };
}

export async function createLinkCode(tenantId: string) {
  const code = crypto.randomBytes(4).toString('hex').toUpperCase();
  await WhatsAppLinkModel.init();
  await WhatsAppLinkModel.updateOne(
    { tenantId },
    { $set: { code, codeExpiresAt: new Date(Date.now() + 10 * 60_000) } },
    { upsert: true },
  );
  return { code };
}

export async function getLink(tenantId: string) {
  const link = await WhatsAppLinkModel.findOne({ tenantId }).lean().exec();
  return {
    configured: Boolean(env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID && env.WHATSAPP_APP_SECRET),
    phone: link?.phone ?? null,
    storvaNumber: env.STORVA_WHATSAPP_NUMBER ?? null,
  };
}

export async function unlink(tenantId: string): Promise<void> {
  await WhatsAppLinkModel.deleteOne({ tenantId });
}

export async function handleMessage(msg: IncomingMessage): Promise<void> {
  await WhatsAppMessageModel.init();
  try {
    await WhatsAppMessageModel.create({ _id: msg.id });
  } catch (err) {
    if ((err as { code?: number }).code === 11000) return; // duplicate delivery
    throw err;
  }

  const text = (msg.text?.body ?? msg.image?.caption ?? '').trim();
  const code = /^link\s+([0-9a-f]{8})$/i.exec(text)?.[1]?.toUpperCase();
  if (code) {
    await WhatsAppLinkModel.init();
    const found = await WhatsAppLinkModel.findOne({ code, codeExpiresAt: { $gt: new Date() } });
    const taken = await WhatsAppLinkModel.exists({ phone: msg.from, tenantId: { $ne: found?.tenantId } });
    if (!found || taken) return send(msg.from, R.unknown.en);
    await WhatsAppLinkModel.updateOne(
      { _id: found._id, code },
      { $set: { phone: msg.from, draft: null }, $unset: { code: 1, codeExpiresAt: 1 } },
    );
    return send(msg.from, R.linked[found.lang as Lang]);
  }

  const link = await WhatsAppLinkModel.findOne({ phone: msg.from });
  if (!link) return send(msg.from, R.unknown[detectLang(text)]);
  const lang = detectLang(text, link.lang as Lang);
  if (lang !== link.lang) await WhatsAppLinkModel.updateOne({ _id: link._id }, { lang });

  const tenantId = String(link.tenantId);
  const tenant = await TenantModel.findById(tenantId);
  if (!tenant || tenant.status !== 'active') return send(msg.from, R.unknown[lang]);
  const sub = await SubscriptionModel.findOne({ ownerId: tenant.ownerId }).lean().exec();
  if (buildEntitlements(sub).effectivePlanId === 'free') return send(msg.from, R.paid[lang]);

  const summary = (d: { name?: string | null; price?: number | null; description?: string | null }) =>
    `${d.name}\n₹${d.price}\n${d.description ?? ''}\n\n${R.confirm[lang]}`;

  try {
    if (msg.type === 'image' && msg.image) {
      const image = await downloadImage(msg.image.id);
      const { result } = await generate(tenantId, 'extract', {}, image);
      const file = `${crypto.randomUUID()}.${image.mimeType === 'image/png' ? 'png' : 'jpg'}`;
      const dir = path.join(UPLOAD_ROOT_DIR, 'tenants', tenantId);
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(path.join(dir, file), image.data);
      const draft = {
        imageUrl: `/uploads/tenants/${tenantId}/${file}`,
        name: (result['title'] ?? 'New product').slice(0, 160),
        description: (result['description'] ?? '').slice(0, 5000),
        price: parsePrice(text),
      };
      await WhatsAppLinkModel.updateOne({ _id: link._id }, { draft });
      return send(msg.from, draft.price ? summary(draft) : R.needPrice[lang]);
    }

    const draft = link.draft;
    if (!draft) return send(msg.from, R.help[lang]);
    if (NO.test(text)) {
      await WhatsAppLinkModel.updateOne({ _id: link._id }, { draft: null });
      return send(msg.from, R.cancelled[lang]);
    }
    const price = parsePrice(text);
    if (price) {
      await WhatsAppLinkModel.updateOne({ _id: link._id }, { 'draft.price': price });
      return send(msg.from, summary({ name: draft.name, description: draft.description, price }));
    }
    if (!draft.price) return send(msg.from, R.needPrice[lang]);
    if (!YES.test(text)) return send(msg.from, R.confirm[lang]);

    // Claim the draft first so two quick "YES" messages publish only once.
    const claimed = await WhatsAppLinkModel.findOneAndUpdate({ _id: link._id, draft: { $ne: null } }, { draft: null });
    const d = claimed?.draft;
    if (!d) return;
    try {
      const product = await runWithTenantContext({ tenantId, tenantSlug: tenant.slug }, () =>
        createProduct({
          name: d.name!,
          description: d.description ?? '',
          sku: `WA-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
          price: d.price!,
          images: [{ url: d.imageUrl!, alt: d.name!, isPrimary: true }],
          trackInventory: false,
          status: 'active',
        }),
      );
      return send(msg.from, `${R.published[lang]} ${product.name}`);
    } catch (err) {
      await WhatsAppLinkModel.updateOne({ _id: link._id }, { draft: d });
      throw err;
    }
  } catch (err) {
    console.error('[STORVA WA]', err instanceof Error ? err.message : err);
    const reason = err instanceof AppError ? err.message : 'Please try again.';
    return send(msg.from, `${R.failed[lang]} ${reason}`);
  }
}

/** One failing message must not drop the rest of the batch. */
export async function processMessages(messages: IncomingMessage[], handle = handleMessage): Promise<void> {
  for (const message of messages) {
    await handle(message).catch((err) => console.error('[STORVA WA]', err));
  }
}
