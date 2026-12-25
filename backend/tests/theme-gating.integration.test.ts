import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { Types } from 'mongoose';
import './helpers/requireTestDatabase';
import { createApp } from '../src/app';
import { connectDatabase, disconnectDatabase } from '../src/config/database';
import { StoreThemeModel, SubscriptionModel, TenantModel, UserModel } from '../src/models';
import { signAccessToken } from '../src/utils/auth';
import { TEMPLATE_PRESETS } from '../src/utils/templatePresets';

/** Which templates each plan may select, over HTTP with a real database. */
describe('Template plan gating', () => {
  const run = Date.now().toString(36);
  const owners: Types.ObjectId[] = [];
  let server: http.Server;
  let base = '';

  before(async () => {
    await connectDatabase();
    server = createApp().listen(0);
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    base = `http://127.0.0.1:${address.port}/api/v1`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    const tenants = await TenantModel.find({ ownerId: { $in: owners } }).select('_id').lean();
    await Promise.all([
      ...tenants.map((t) => StoreThemeModel.deleteMany({ tenantId: t._id })),
      SubscriptionModel.deleteMany({ ownerId: { $in: owners } }),
      TenantModel.deleteMany({ ownerId: { $in: owners } }),
      UserModel.deleteMany({ _id: { $in: owners } }),
    ]);
    await disconnectDatabase();
  });

  const day = 24 * 60 * 60 * 1000;
  const cases = [
    { name: 'free', planId: 'free', status: 'free', growth: 403, pro: 403 },
    { name: 'growth', planId: 'growth', status: 'active', growth: 200, pro: 403 },
    { name: 'pro', planId: 'pro', status: 'active', growth: 200, pro: 200 },
    { name: 'enterprise', planId: 'enterprise', status: 'active', growth: 200, pro: 200 },
    { name: 'expired-trial', planId: 'pro', status: 'trialing', trial: -day, growth: 403, pro: 403 },
  ] as const;

  for (const c of cases) {
    it(`${c.name} plan`, async () => {
      const slug = `gate-${c.name}-${run}`;
      const owner = await UserModel.create({
        fullName: 'Gate Owner', email: `${slug}@storva.test`, passwordHash: 'x'.repeat(60),
        role: 'store_owner', status: 'active',
      });
      const ownerId = owner._id as Types.ObjectId;
      owners.push(ownerId);
      const tenant = await TenantModel.create({
        name: slug, slug, nameLower: slug, domain: `${slug}.storva.online`,
        ownerId, ownerEmail: owner.email, status: 'active',
      });
      await SubscriptionModel.create({
        ownerId, planId: c.planId, status: c.status,
        trialEndsAt: 'trial' in c ? new Date(Date.now() + c.trial) : null,
        currentPeriodEnd: c.status === 'active' ? new Date(Date.now() + day) : null,
      });
      const token = signAccessToken({ sub: String(ownerId), email: owner.email, role: 'store_owner', tenantId: null });

      for (const [tier, expected] of [['GROWTH', c.growth], ['PRO', c.pro]] as const) {
        const preset = TEMPLATE_PRESETS.find((p) => p.tier === tier)!;
        const res = await fetch(`${base}/themes/current`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
            'x-tenant-id': String(tenant._id),
          },
          body: JSON.stringify({ presetId: preset.id }),
        });
        const body = (await res.json()) as { error?: { code?: string }; code?: string };
        assert.equal(res.status, expected, `${tier}: ${JSON.stringify(body)}`);
        if (expected === 403) assert.equal(body.error?.code ?? body.code, 'PLAN_REQUIRED');
      }
    });
  }

  it('after a downgrade, only the already live template stays publishable', async () => {
    const slug = `gate-down-${run}`;
    const owner = await UserModel.create({
      fullName: 'Gate Owner', email: `${slug}@storva.test`, passwordHash: 'x'.repeat(60),
      role: 'store_owner', status: 'active',
    });
    const ownerId = owner._id as Types.ObjectId;
    owners.push(ownerId);
    const tenant = await TenantModel.create({
      name: slug, slug, nameLower: slug, domain: `${slug}.storva.online`,
      ownerId, ownerEmail: owner.email, status: 'active',
    });
    const sub = await SubscriptionModel.create({ ownerId, planId: 'pro', status: 'active' });
    const token = signAccessToken({ sub: String(ownerId), email: owner.email, role: 'store_owner', tenantId: null });
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      'x-tenant-id': String(tenant._id),
    };
    const save = async (body: unknown) =>
      (await fetch(`${base}/themes/current`, { method: 'PUT', headers, body: JSON.stringify(body) })).status;
    const publish = async () => (await fetch(`${base}/themes/current/publish`, { method: 'POST', headers })).status;
    const [live, other] = TEMPLATE_PRESETS.filter((p) => p.tier === 'PRO');

    assert.equal(await save({ presetId: live!.id }), 200);
    assert.equal(await publish(), 200);
    assert.equal(await save({ presetId: other!.id }), 200);
    sub.planId = 'free';
    sub.status = 'expired';
    await sub.save();

    assert.equal(await publish(), 403, 'a draft paid template must not go live');
    assert.equal(await save({ presetId: other!.id, announcementBar: { text: 'hi' } }), 200);
    assert.equal(await save({ presetId: 'verdant-classic' }), 200);
    assert.equal(await publish(), 200);
    assert.equal(await save({ presetId: live!.id }), 403);
  });
});
