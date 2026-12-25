import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { NextFunction, Request, Response } from 'express';
import mongoose, { Types } from 'mongoose';
import './helpers/requireTestDatabase';
import { connectDatabase, disconnectDatabase } from '../src/config/database';
import { errorHandler } from '../src/middleware/errorHandler';
import { CustomerModel } from '../src/models';
import { runWithTenantContext } from '../src/utils/tenantContext';

describe('STORVA database resilience (requires MongoDB)', () => {
  const a = new Types.ObjectId();
  const b = new Types.ObjectId();

  before(async () => {
    await connectDatabase();
    for (const tenantId of [a, b]) {
      await CustomerModel.create({ tenantId, fullName: 'Agg', email: `agg-${tenantId}@storva.test` });
    }
  });

  after(async () => {
    await CustomerModel.deleteMany({ tenantId: { $in: [a, b] } });
    await disconnectDatabase();
  });

  it('scopes aggregations to the active store', async () => {
    const rows = await runWithTenantContext({ tenantId: String(a), tenantSlug: 'a' }, async () =>
      CustomerModel.aggregate([{ $match: { tenantId: { $in: [a, b] } } }]),
    );
    assert.deepEqual(rows.map((r) => String(r.tenantId)), [String(a)]);
  });

  it('reports an unreachable database as 503 without leaking details', async () => {
    const offline = mongoose.createConnection();
    const error: Error = await offline
      .openUri('mongodb://127.0.0.1:1/storva_test', { serverSelectionTimeoutMS: 200 })
      .then(() => assert.fail('should not connect'), (e: Error) => e);
    let status = 0;
    let body = '';
    const res = {
      status(code: number) {
        status = code;
        return this;
      },
      json(value: unknown) {
        body = JSON.stringify(value);
      },
    } as unknown as Response;
    errorHandler(error, {} as Request, res, (() => undefined) as NextFunction);
    await offline.close();
    assert.equal(status, 503);
    assert.ok(body.includes('DATABASE_UNAVAILABLE'));
    assert.ok(!(JSON.parse(body) as { error: { message: string } }).error.message.includes('127.0.0.1'));
  });
});
