import { AppError } from './AppError';
import { normalizeState } from './indianStates';

export const GST_RATES = [0, 0.25, 3, 5, 12, 18, 28] as const;

export interface ShippingZoneRule {
  state: string;
  rate: number | null;
  cod: boolean;
  deliver: boolean;
}

export interface ShippingMethodRule {
  id: string;
  name: string;
  rate: number;
  estimatedDays?: string;
  enabled: boolean;
}

export interface OrderPricingInput {
  subtotal: number;
  discountAmount?: number;
  couponCode?: string | null;
  shippingFee?: number;
  freeShippingAbove?: number | null;
  shippingState?: string;
  businessState?: string | null;
  shippingZones?: ShippingZoneRule[];
  shippingMethodId?: string;
  shippingMethods?: ShippingMethodRule[];
  gstEnabled?: boolean;
  pricesIncludeGst?: boolean;
  gstRate?: number;
  currency?: string;
}

export interface OrderPricingQuote {
  subtotal: number;
  discountAmount: number;
  couponCode: string | null;
  shippingFee: number;
  shippingMethod: string;
  taxRate: number;
  taxAmount: number;
  cgst: number;
  sgst: number;
  igst: number;
  pricesIncludeGst: boolean;
  total: number;
  currency: string;
  deliverable: boolean;
  codAllowedForZone: boolean;
}

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Lets old saved values such as "KL" or "Keralam" match "Kerala". */
function toStateKey(value: string | null | undefined): string {
  return (normalizeState(value) ?? value ?? '').trim().toLowerCase();
}

export function isValidGstRate(rate: number): boolean {
  return (GST_RATES as readonly number[]).includes(rate);
}

/**
 * Computes authoritative order totals on the server using store shipping zones,
 * shipping methods, free-shipping thresholds, and GST rules (CGST/SGST vs IGST).
 */
export function calculateOrderTotals(input: OrderPricingInput): OrderPricingQuote {
  const subtotal = roundCurrency(Math.max(0, input.subtotal));
  const discountAmount = roundCurrency(
    Math.min(subtotal, Math.max(0, input.discountAmount ?? 0)),
  );
  const discountedSubtotal = roundCurrency(Math.max(0, subtotal - discountAmount));

  const stateKey = toStateKey(input.shippingState);
  const zone = stateKey
    ? (input.shippingZones ?? []).find(
        (z) => toStateKey(z.state) === stateKey,
      )
    : undefined;

  const deliverable = zone ? zone.deliver !== false : true;
  const codAllowedForZone = zone ? zone.cod !== false : true;

  let baseShipping =
    zone && zone.rate !== null && zone.rate !== undefined
      ? Math.max(0, Number(zone.rate))
      : Math.max(0, input.shippingFee ?? 0);
  let shippingMethod = 'standard';

  const enabledMethods = (input.shippingMethods ?? []).filter((m) => m.enabled);
  if (input.shippingMethodId && enabledMethods.length > 0) {
    const selectedMethod = enabledMethods.find((m) => m.id === input.shippingMethodId);
    if (!selectedMethod) {
      throw new AppError('Selected shipping method is not available', 400, 'INVALID_SHIPPING_METHOD');
    }
    baseShipping = Math.max(0, selectedMethod.rate);
    shippingMethod = selectedMethod.id;
  }

  const freeThreshold = input.freeShippingAbove ?? null;
  const shippingFee =
    subtotal === 0 || (freeThreshold !== null && discountedSubtotal >= freeThreshold)
      ? 0
      : roundCurrency(baseShipping);

  // Preserve backward compatibility: if gstEnabled is omitted, use gstRate > 0 as enabled
  const gstActive = input.gstEnabled !== undefined ? input.gstEnabled : (input.gstRate ?? 0) > 0;
  const rawRate = gstActive ? Math.max(0, Math.min(28, input.gstRate ?? 0)) : 0;
  const pricesIncludeGst = Boolean(input.pricesIncludeGst);

  let taxAmount: number;
  let total: number;

  if (gstActive && rawRate > 0 && pricesIncludeGst) {
    const gross = roundCurrency(discountedSubtotal + shippingFee);
    const taxable = roundCurrency(gross / (1 + rawRate / 100));
    taxAmount = roundCurrency(gross - taxable);
    total = gross;
  } else {
    const taxableBase = discountedSubtotal + shippingFee;
    taxAmount = roundCurrency((taxableBase * rawRate) / 100);
    total = roundCurrency(discountedSubtotal + shippingFee + taxAmount);
  }

  const businessStateKey = toStateKey(input.businessState);
  const isIntraState = Boolean(businessStateKey && stateKey && businessStateKey === stateKey);
  const cgst = isIntraState ? roundCurrency(taxAmount / 2) : 0;
  const sgst = isIntraState ? roundCurrency(taxAmount - cgst) : 0;
  const igst = !isIntraState ? taxAmount : 0;

  return {
    subtotal,
    discountAmount,
    couponCode: input.couponCode ?? null,
    shippingFee,
    shippingMethod,
    taxRate: rawRate,
    taxAmount,
    cgst,
    sgst,
    igst,
    pricesIncludeGst,
    total,
    currency: input.currency ?? 'INR',
    deliverable,
    codAllowedForZone,
  };
}

/** Indian financial year label (April–March, India time), e.g. "2026-27". */
export function financialYearLabel(at: Date): string {
  const ist = new Date(at.getTime() + 5.5 * 3600 * 1000);
  const y = ist.getUTCFullYear();
  const m = ist.getUTCMonth() + 1;
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/** Amount in words for Indian GST invoices. */
export function rupeesInWords(amount: number): string {
  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seven', 'Eighty', 'Ninety'];
  // fix 70 typo cleanly below
  tens[7] = 'Seventy';

  const two = (n: number): string =>
    n < 20 ? (ones[n] ?? '') : `${tens[Math.floor(n / 10)] ?? ''}${n % 10 ? ` ${ones[n % 10] ?? ''}` : ''}`;
  const three = (n: number): string =>
    n >= 100 ? `${ones[Math.floor(n / 100)] ?? ''} Hundred${n % 100 ? ` ${two(n % 100)}` : ''}` : two(n);
  const words = (n: number): string => {
    if (n === 0) return 'Zero';
    const parts: string[] = [];
    const crore = Math.floor(n / 10000000);
    const lakh = Math.floor((n % 10000000) / 100000);
    const thousand = Math.floor((n % 100000) / 1000);
    const rest = n % 1000;
    if (crore) parts.push(`${words(crore)} Crore`);
    if (lakh) parts.push(`${two(lakh)} Lakh`);
    if (thousand) parts.push(`${two(thousand)} Thousand`);
    if (rest) parts.push(three(rest));
    return parts.join(' ');
  };

  const safe = Math.max(0, amount);
  const rupees = Math.floor(safe);
  const paise = Math.round((safe - rupees) * 100);
  return `Rupees ${words(rupees)}${paise ? ` and ${two(paise)} Paise` : ''} Only`;
}
