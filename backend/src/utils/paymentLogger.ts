/**
 * Structured payment & refund event logger.
 * Only logs allowlisted non-sensitive identifiers; never logs secrets, signatures, or card/bank details.
 */
export function logPaymentEvent(input: {
  eventType: string;
  status: 'info' | 'success' | 'warning' | 'error';
  orderId?: string;
  tenantId?: string;
  amount?: number;
  gatewayOrderId?: string | null;
  gatewayPaymentId?: string | null;
  gatewayRefundId?: string | null;
  message: string;
}): void {
  const payload = {
    ts: new Date().toISOString(),
    eventType: input.eventType,
    status: input.status,
    ...(input.orderId ? { orderId: input.orderId } : {}),
    ...(input.tenantId ? { tenantId: input.tenantId } : {}),
    ...(typeof input.amount === 'number' ? { amount: input.amount } : {}),
    ...(input.gatewayOrderId ? { gatewayOrderId: input.gatewayOrderId } : {}),
    ...(input.gatewayPaymentId ? { gatewayPaymentId: input.gatewayPaymentId } : {}),
    ...(input.gatewayRefundId ? { gatewayRefundId: input.gatewayRefundId } : {}),
    message: input.message,
  };

  if (input.status === 'warning' || input.status === 'error') {
    console.warn(`[STORVA PAYMENT] ${JSON.stringify(payload)}`);
  } else {
    console.info(`[STORVA PAYMENT] ${JSON.stringify(payload)}`);
  }
}
