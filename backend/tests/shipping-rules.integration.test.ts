import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { Types } from 'mongoose';
import './helpers/requireTestDatabase';
import { createApp } from '../src/app';
import { connectDatabase, disconnectDatabase } from '../src/config/database';
import { TenantModel, UserModel } from '../src/models';
import { signAccessToken } from '../src/utils/auth';

describe('Shipping rules', () => {
  const run = Date.now().toString(36);
  const users: Types.ObjectId[] = [];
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
    await TenantModel.deleteMany({ ownerId: { $in: users } });
    await UserModel.deleteMany({ _id: { $in: users } });
    await disconnectDatabase();
  });

  async function makeOwner(label: string) {
    const email = `${label}-${run}@storva.test`;
    const user = await UserModel.create({
      fullName: 'Ship Owner', email, passwordHash: 'x'.repeat(60), role: 'store_owner', status: 'active',
    });
    users.push(user._id as Types.ObjectId);
    return { id: user._id as Types.ObjectId, email, token: signAccessToken({ sub: String(user._id), email, role: 'store_owner', tenantId: null }) };
  }

  it('the owner saves zones and methods; another owner cannot', async () => {
    const owner = await makeOwner('ship-a');
    const stranger = await makeOwner('ship-b');
    const slug = `ship-${run}`;
    const tenant = await TenantModel.create({
      name: slug, slug, nameLower: slug, domain: `${slug}.storva.online`,
      ownerId: owner.id, ownerEmail: owner.email, status: 'active',
    });
    const patch = (token: string, settings: unknown) =>
      fetch(`${base}/stores/${String(tenant._id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ settings }),
      });

    const saved = await patch(owner.token, {
      shippingZones: [{ state: 'Kerala', rate: 40, cod: false, deliver: true }],
      shippingMethods: [{ id: 'express', name: 'Express', rate: 90, enabled: true }],
    });
    assert.equal(saved.status, 200, await saved.text());
    const denied = await patch(stranger.token, { shippingZones: [] });
    assert.ok(denied.status === 403 || denied.status === 404, `got ${denied.status}`);

    const stored = (await TenantModel.findById(tenant._id))!.settings;
    assert.equal(stored.shippingZones?.[0]?.rate, 40);
    assert.equal(stored.shippingMethods?.[0]?.id, 'express');
  });
});
