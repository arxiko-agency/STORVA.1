import { Router } from 'express';
import { z } from 'zod';
import { getHealth } from '../controllers/health.controller';
import { validateRequest } from '../middleware/validateRequest';

const healthQuerySchema = z.object({
  verbose: z.enum(['true', 'false']).optional(),
});

const router = Router();

router.get('/', validateRequest({ query: healthQuerySchema }), getHealth);

export const healthRouter = router;
