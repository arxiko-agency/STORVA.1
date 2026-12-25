import express, { Router } from 'express';
import { razorpayWebhook } from '../controllers/payment.controller';

const router = Router();

router.post(
  '/razorpay',
  express.raw({ type: 'application/json', limit: '256kb' }),
  razorpayWebhook,
);

export const webhooksRouter = router;
