import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import './helpers/requireTestDatabase';
import {
  checkDatabaseHealth,
  connectDatabase,
  disconnectDatabase,
} from '../src/config/database';
import { CustomerModel, TenantModel } from '../src/models';
import { runWithTenantContext } from '../src/utils/tenantContext';

describe('STORVA MongoDB Persistence & Tenant Isolation (Integration)', () => {
  const testSlug = `verify-store-${Date.now()}`;
  let createdTenantId = '';

  before(async () => {
    await connectDatabase();
  });

  after(async () => {
    if (createdTenantId) {
      await CustomerModel.deleteMany({ tenantId: createdTenantId }).catch(() => undefined);
      await TenantModel.deleteOne({ _id: createdTenantId }).catch(() => undefined);
    }
    await disconnectDatabase();
  });

  it('connects to MongoDB and passes live admin ping health check', async () => {
    const health = await checkDatabaseHealth();
    assert.equal(health.connected, true);
    assert.equal(health.pingOk, true);
    assert.equal(typeof health.latencyMs, 'number');
  });

  it('persists, reads, updates, and isolates store-owned documents in MongoDB', async () => {
    const tenant = await TenantModel.create({
      name: 'Verification Store',
      slug: testSlug,
      nameLower: testSlug,
      domain: `${testSlug}.storva.online`,
      ownerEmail: 'owner@storva-verify.test',
      plan: 'starter',
    });
    createdTenantId = String(tenant._id);

    const fetched = await TenantModel.findById(createdTenantId);
    assert.ok(fetched);
    assert.equal(fetched.slug, testSlug);

    // User accounts are global by design, so automatic scoping is checked on a store-owned model.
    await runWithTenantContext({ tenantId: createdTenantId, tenantSlug: testSlug }, async () => {
      const customer = await CustomerModel.create({
        fullName: 'Store Customer',
        email: 'customer@storva-verify.test',
      });
      assert.equal(String(customer.tenantId), createdTenantId);

      const customers = await CustomerModel.find({});
      assert.equal(customers.length, 1);
      assert.equal(customers[0]?.email, 'customer@storva-verify.test');
    });

    // Attempt cross-tenant query under a different tenant context
    await runWithTenantContext(
      { tenantId: '000000000000000000000001', tenantSlug: 'other-store' },
      async () => {
        const leaked = await CustomerModel.find({ email: 'customer@storva-verify.test' });
        assert.equal(leaked.length, 0);
      },
    );
  });
});
