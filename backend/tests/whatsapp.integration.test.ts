import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { Types } from 'mongoose';
import './helpers/requireTestDatabase';
import { createApp } from '../src/app';
import { connectDatabase, disconnectDatabase } from '../src/config/database';
import { env } from '../src/config/env';
import { UPLOAD_ROOT_DIR } from '../src/config/upload';
import { ProductModel, SubscriptionModel, TenantModel } from '../src/models';
import { AiUsageModel } from '../src/models/AiUsage.model';
import { WhatsAppLinkModel, WhatsAppMessageModel } from '../src/models/WhatsApp.model';
import { createLinkCode, handleMessage } from '../src/services/whatsapp.service';

describe('WhatsApp product upload (Meta and Gemini stubbed)', () => {
  const run = Date.now().toString(36);
  const ownerId = new Types.ObjectId();
  const phone = `91${Date.now()}`.slice(0, 12);
  const realFetch = globalThis.fetch;
  const sent: string[] = [];
  let tenantId = '';
  let n = 0;
  const text = (body: string, id = `${run}-${n++}`) => handleMessage({ id, from: phone, type: 'text', text: { body } });

  before(async () => {
    await connectDatabase();
    Object.assign(env, { GEMINI_API_KEY: 'g', WHATSAPP_ACCESS_TOKEN: 't', WHATSAPP_PHONE_NUMBER_ID: '1', WHATSAPP_APP_SECRET: 's' });
    const t = await TenantModel.create({
      name: `wa-${run}`, slug: `wap-${run}`, nameLower: `wa-${run}`, domain: `wap-${run}.storva.online`, ownerId, ownerEmail: 'w@storva.test',
    });
    tenantId = String(t._id);
    globalThis.fetch = (async (input: any, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('generativelanguage')) {
        return Response.json({ candidates: [{ content: { parts: [{ text: '{"title":"Plum Cake"}' }] } }] });
      }
      if (url.endsWith('/messages')) {
        sent.push(JSON.parse(String(init!.body)).text.body);
        return Response.json({});
      }
      if (url.endsWith('/media1')) return Response.json({ url: 'https://media.test/f', mime_type: 'image/jpeg' });
      return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0x00]));
    }) as typeof fetch;
  });

  after(async () => {
    globalThis.fetch = realFetch;
    await Promise.all([
      TenantModel.deleteOne({ _id: tenantId }), SubscriptionModel.deleteMany({ ownerId }), AiUsageModel.deleteMany({ ownerId }),
      ProductModel.deleteMany({ tenantId }), WhatsAppLinkModel.deleteMany({ tenantId }),
      WhatsAppMessageModel.deleteMany({ _id: new RegExp(`^${run}`) }),
      fs.rm(path.join(UPLOAD_ROOT_DIR, 'tenants', tenantId), { recursive: true, force: true }),
    ]);
    await disconnectDatabase();
  });

  it('rejects a webhook with a bad signature and accepts a good one', async () => {
    const server = createApp().listen(0);
    const { port } = server.address() as { port: number };
    const body = '{"entry":[]}';
    const post = (sig: string) =>
      realFetch(`http://127.0.0.1:${port}/api/v1/whatsapp/webhook`, {
        method: 'POST', body, headers: { 'content-type': 'application/json', 'x-hub-signature-256': sig },
      });
    try {
      assert.equal((await post('sha256=bad')).status, 401);
      assert.equal((await post('sha256=' + crypto.createHmac('sha256', 's').update(body).digest('hex'))).status, 200);
    } finally {
      server.close();
    }
  });

  it('links by code, refuses the free plan, then publishes exactly once', async () => {
    const { code } = await createLinkCode(tenantId);
    await text(`LINK ${code}`);
    assert.match(sent.at(-1)!, /linked/);
    await text('hello');
    assert.match(sent.at(-1)!, /paid plan/);

    await SubscriptionModel.create({ ownerId, planId: 'growth', status: 'active', currentPeriodEnd: new Date(Date.now() + 86_400_000) });
    const photo = { id: `${run}-photo`, from: phone, type: 'image', image: { id: 'media1', caption: '450' } };
    await handleMessage(photo);
    await handleMessage(photo); // duplicate delivery
    assert.equal(sent.filter((s) => s.includes('Plum Cake')).length, 1);
    assert.equal(await ProductModel.countDocuments({ tenantId }), 0);

    await Promise.all([text('YES'), text('yes')]);
    const products = await ProductModel.find({ tenantId }).lean();
    assert.equal(products.length, 1);
    assert.equal(products[0]!.price, 450);
  });
});
