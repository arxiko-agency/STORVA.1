import { Types } from 'mongoose';
import { env } from '../config/env';
import { SubscriptionModel, TenantModel } from '../models';
import { AiUsageModel } from '../models/AiUsage.model';
import { AppError } from '../utils/AppError';
import { buildEntitlements } from './subscription.service';

export const AI_COSTS = { title: 1, description: 2, seo: 2, caption: 1, extract: 3 } as const;
export type AiTask = keyof typeof AI_COSTS;

const PROMPTS: Record<AiTask, string> = {
  title: 'Write one short product title. Return JSON {"title": string}.',
  description: 'Write a product description under 80 words. Return JSON {"description": string}.',
  seo: 'Write SEO text. Return JSON {"seoTitle": string (max 60 characters), "seoDescription": string (max 155 characters)}.',
  caption: 'Write a social media caption with a few hashtags. Return JSON {"caption": string}.',
  extract: 'Look at the product photo. Return JSON {"title": string, "description": string}.',
};

async function account(tenantId: string) {
  const tenant = await TenantModel.findById(tenantId).select('ownerId').lean().exec();
  if (!tenant?.ownerId) throw new AppError('Store not found', 404, 'TENANT_NOT_FOUND');
  const ownerId = new Types.ObjectId(String(tenant.ownerId));
  const sub = await SubscriptionModel.findOne({ ownerId }).lean().exec();
  const now = new Date();
  return {
    ownerId,
    plan: buildEntitlements(sub),
    period: now.toISOString().slice(0, 7),
    resetsAt: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString(),
  };
}

export async function getAiStatus(tenantId: string) {
  const { ownerId, plan, period, resetsAt } = await account(tenantId);
  const usage = await AiUsageModel.findOne({ ownerId, period }).lean().exec();
  const unlimited = plan.isUnlimitedAi;
  return {
    configured: Boolean(env.GEMINI_API_KEY),
    allowed: plan.aiStudioAllowed,
    unlimited,
    remaining: unlimited ? null : Math.max(0, plan.aiCreditsMonthly - (usage?.used ?? 0)),
    resetsAt,
  };
}

async function callGemini(parts: unknown[]): Promise<Record<string, string>> {
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${env.GEMINI_MODEL}:generateContent`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY! },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: { responseMimeType: 'application/json' },
        }),
        signal: AbortSignal.timeout(30_000),
      },
    );
    if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
    const body = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const data: unknown = JSON.parse(body.candidates?.[0]?.content?.parts?.[0]?.text ?? '');
    const entries = Object.entries(data as object).filter(([, v]) => typeof v === 'string' && v.trim());
    if (!entries.length) throw new Error('Empty AI response');
    return Object.fromEntries(entries) as Record<string, string>;
  } catch (err) {
    console.error('[STORVA AI]', err instanceof Error ? err.message : err);
    throw new AppError('AI could not generate a result. No credits were used.', 502, 'AI_FAILED');
  }
}

export async function generate(
  tenantId: string,
  task: AiTask,
  input: { name?: string; description?: string },
  image?: { mimeType: string; data: Buffer },
) {
  if (!env.GEMINI_API_KEY) throw new AppError('AI Studio is not configured', 503, 'AI_NOT_CONFIGURED');
  const { ownerId, plan, period } = await account(tenantId);
  if (!plan.aiStudioAllowed) throw new AppError('Upgrade your plan to use AI Studio', 403, 'AI_LOCKED');
  if (task === 'extract' && !image) throw new AppError('Choose a product photo', 400, 'IMAGE_REQUIRED');
  if (task !== 'extract' && !input.name?.trim()) {
    throw new AppError('Enter a product name first', 400, 'NAME_REQUIRED');
  }

  const cost = AI_COSTS[task];
  await AiUsageModel.init();
  await AiUsageModel.updateOne({ ownerId, period }, { $setOnInsert: { used: 0 } }, { upsert: true }).catch(
    (err: { code?: number }) => {
      if (err.code !== 11000) throw err; // another request created it first
    },
  );
  // Reserve credits atomically so parallel requests cannot overspend.
  const limit = plan.isUnlimitedAi ? {} : { used: { $lte: plan.aiCreditsMonthly - cost } };
  const reserved = await AiUsageModel.updateOne({ ownerId, period, ...limit }, { $inc: { used: cost } });
  if (!reserved.modifiedCount) {
    throw new AppError('Monthly AI credits are used up', 402, 'AI_CREDITS_EXHAUSTED');
  }

  try {
    const parts: unknown[] = [
      {
        text: `${PROMPTS[task]} Use only facts from the input. Do not invent prices, materials or certifications.
Product name: ${input.name ?? ''}
Notes: ${input.description ?? ''}`,
      },
    ];
    if (image) parts.push({ inline_data: { mime_type: image.mimeType, data: image.data.toString('base64') } });
    const result = await callGemini(parts);
    return { result, status: await getAiStatus(tenantId) };
  } catch (err) {
    await AiUsageModel.updateOne({ ownerId, period }, { $inc: { used: -cost } });
    throw err;
  }
}
