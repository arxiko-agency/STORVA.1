import { Request, Response, Router } from 'express';
import { env } from '../config/env';
import { AuthenticatedRequest, authenticate, authorizeRoles } from '../middleware/auth';
import { RequestWithTenant, requireTenantContext } from '../middleware/tenantContext';
import { getAuthorizedStore } from '../services/tenant.service';
import { createLinkCode, getLink, IncomingMessage, processMessages, unlink, validSignature } from '../services/whatsapp.service';
import { sendSuccess } from '../utils/apiResponse';
import { asyncHandler } from '../utils/asyncHandler';

interface WebhookBody {
  entry?: { changes?: { value?: { messages?: IncomingMessage[] } }[] }[];
}

export const whatsappRouter = Router();

// Meta calls this once to verify the webhook URL.
whatsappRouter.get('/webhook', (req: Request, res: Response) => {
  if (env.WHATSAPP_VERIFY_TOKEN && req.query['hub.verify_token'] === env.WHATSAPP_VERIFY_TOKEN) {
    res.type('text/plain').send(String(req.query['hub.challenge'] ?? ''));
    return;
  }
  res.sendStatus(403);
});

whatsappRouter.post('/webhook', (req: Request, res: Response) => {
  const raw = req.body as Buffer;
  if (!Buffer.isBuffer(raw) || !validSignature(raw, req.header('x-hub-signature-256'))) {
    res.sendStatus(401);
    return;
  }
  let messages: IncomingMessage[];
  try {
    const body = JSON.parse(raw.toString('utf8'));
    messages = ((body as WebhookBody).entry ?? []).flatMap((e) => (e.changes ?? []).flatMap((c) => c.value?.messages ?? []));
  } catch {
    res.sendStatus(400);
    return;
  }
  res.sendStatus(200); // Meta retries slow webhooks, so answer before doing the work
  void processMessages(messages);
});

async function ownedStoreId(req: Request): Promise<string> {
  const user = (req as AuthenticatedRequest).user!;
  const store = await getAuthorizedStore(String((req as RequestWithTenant).tenant!._id), {
    userId: user.userId,
    role: user.role,
  });
  return String(store._id);
}

const owner = [authenticate, authorizeRoles('store_owner', 'super_admin'), requireTenantContext];

whatsappRouter.get('/link', ...owner, asyncHandler(async (req: Request, res: Response) => {
  sendSuccess(res, await getLink(await ownedStoreId(req)));
}));
whatsappRouter.post('/link', ...owner, asyncHandler(async (req: Request, res: Response) => {
  sendSuccess(res, await createLinkCode(await ownedStoreId(req)));
}));
whatsappRouter.delete('/link', ...owner, asyncHandler(async (req: Request, res: Response) => {
  await unlink(await ownedStoreId(req));
  sendSuccess(res, { phone: null });
}));
