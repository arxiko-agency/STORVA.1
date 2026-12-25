import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { Types } from 'mongoose';
import { createApp } from '../src/app';
import { signAccessToken } from '../src/utils/auth';
import './helpers/requireTestDatabase';
import { connectDatabase, disconnectDatabase } from '../src/config/database';
import { env } from '../src/config/env';
import { SubscriptionModel, TenantModel, UserModel } from '../src/models';
import { AiUsageModel } from '../src/models/AiUsage.model';
import { generate, getAiStatus } from '../src/services/ai.service';

describe('AI Studio credits (Gemini stubbed)', () => {
  const ownerId = new Types.ObjectId();
  const slug = `ai-${Date.now().toString(36)}`;
  const realFetch = globalThis.fetch;
  let tenantId = '';
  let fail = false;

  before(async () => {
    await connectDatabase();
    (env as { GEMINI_API_KEY?: string }).GEMINI_API_KEY = 'dummy';
    const t = await TenantModel.create({
      name: slug, slug, nameLower: slug, domain: `${slug}.storva.online`, ownerId, ownerEmail: 'ai@storva.test',
    });
    tenantId = String(t._id);
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"title":"Cake"}' }] } }] }),
        { status: fail ? 500 : 200 },
      )) as typeof fetch;
  });

  after(async () => {
    globalThis.fetch = realFetch;
    await Promise.all([
      TenantModel.deleteOne({ _id: tenantId }),
      SubscriptionModel.deleteMany({ ownerId }),
      AiUsageModel.deleteMany({ ownerId }),
    ]);
    await disconnectDatabase();
  });

  it('is locked on the free plan', async () => {
    await assert.rejects(generate(tenantId, 'title', { name: 'cake' }), /Upgrade/);
  });

  it('charges only on success and never overspends', async () => {
    await SubscriptionModel.create({
      ownerId, planId: 'growth', status: 'active', currentPeriodEnd: new Date(Date.now() + 86_400_000),
    });
    fail = true;
    await assert.rejects(generate(tenantId, 'title', { name: 'cake' }), /No credits/);
    assert.equal((await getAiStatus(tenantId)).remaining, 500);
    fail = false;
    assert.equal((await generate(tenantId, 'title', { name: 'cake' })).status.remaining, 499);
    await AiUsageModel.updateOne({ ownerId }, { used: 498 });
    const runs = await Promise.allSettled([1, 2, 3, 4].map(() => generate(tenantId, 'title', { name: 'cake' })));
    assert.equal(runs.filter((r) => r.status === 'fulfilled').length, 2);
  });

  it('refuses another owner who sends this store in the tenant header', async () => {
    const stranger = new Types.ObjectId();
    for (const _id of [ownerId, stranger]) {
      await UserModel.create({
        _id, fullName: 'AI', email: `${String(_id)}@storva.test`, passwordHash: 'x'.repeat(60),
        role: 'store_owner', status: 'active',
      });
    }
    const server = createApp().listen(0);
    const { port } = server.address() as { port: number };
    const call = (sub: Types.ObjectId) =>
      realFetch(`http://127.0.0.1:${port}/api/v1/ai/status`, {
        headers: {
          authorization: `Bearer ${signAccessToken({ sub: String(sub), email: 'x@storva.test', role: 'store_owner', tenantId: null })}`,
          'x-tenant-slug': slug,
        },
      });
    try {
      assert.equal((await call(ownerId)).status, 200);
      assert.equal((await call(stranger)).status, 403);
    } finally {
      server.close();
      await UserModel.deleteMany({ _id: { $in: [ownerId, stranger] } });
    }
  });
});
