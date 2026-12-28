// ==========================================
// COUPON / DISCOUNT CODE SYSTEM
// Admin creates codes (percent or flat BDT off); buyer applies one
// during the payment flow. usedCount only increases when the admin
// approves the order, never on submit/reject.
// Pure logic lives here so it can be unit-tested without the server.
// ==========================================

export type CouponType = 'percent' | 'flat';

export interface Coupon {
  /** Normalized code: uppercase, e.g. "EID50". Also the Firebase key. */
  code: string;
  type: CouponType;
  /** Percent (1-100) for type=percent, BDT amount for type=flat. */
  value: number;
  /** Maximum number of approved orders; null = unlimited. */
  maxUses: number | null;
  usedCount: number;
  /** ISO instant after which the coupon stops working; null = no expiry. */
  expiresAt: string | null;
  active: boolean;
  createdAt: string;
}

/** Uppercase + trim. Buyers may type the code in any case. */
export function normalizeCouponCode(raw: string): string {
  return (raw || '').trim().toUpperCase();
}

/**
 * Code format: 3-20 chars, letters/digits/dash/underscore.
 * (Also keeps the code safe as a Firebase key: no . $ # [ ] / allowed.)
 */
export function isValidCouponCode(raw: string): boolean {
  return /^[A-Z0-9][A-Z0-9_-]{2,19}$/.test(normalizeCouponCode(raw));
}

export function isValidCouponValue(type: CouponType, value: number): boolean {
  if (!Number.isInteger(value) || value < 1) return false;
  if (type === 'percent' && value > 100) return false;
  return true;
}

export function createCoupon(input: {
  code: string;
  type: CouponType;
  value: number;
  maxUses?: number | null;
  /** Days from now until expiry; null/undefined = no expiry. */
  expiryDays?: number | null;
}, now: Date = new Date()): Coupon {
  const expiryDays = input.expiryDays && input.expiryDays > 0 ? Math.floor(input.expiryDays) : null;
  return {
    code: normalizeCouponCode(input.code),
    type: input.type,
    value: Math.floor(input.value),
    maxUses: input.maxUses && input.maxUses > 0 ? Math.floor(input.maxUses) : null,
    usedCount: 0,
    expiresAt: expiryDays ? new Date(now.getTime() + expiryDays * 24 * 60 * 60 * 1000).toISOString() : null,
    active: true,
    createdAt: now.toISOString()
  };
}

export type CouponRejectReason = 'not_found' | 'inactive' | 'expired' | 'used_up';

export type CouponValidation =
  | { ok: true; coupon: Coupon }
  | { ok: false; reason: CouponRejectReason };

/** Can this coupon be applied right now? Expiry is an absolute instant. */
export function validateCoupon(coupon: Coupon | undefined | null, now: Date = new Date()): CouponValidation {
  if (!coupon) return { ok: false, reason: 'not_found' };
  if (!coupon.active) return { ok: false, reason: 'inactive' };
  if (coupon.expiresAt) {
    const expiryMs = new Date(coupon.expiresAt).getTime();
    if (!Number.isNaN(expiryMs) && now.getTime() >= expiryMs) {
      return { ok: false, reason: 'expired' };
    }
  }
  if (coupon.maxUses !== null && coupon.maxUses !== undefined && coupon.usedCount >= coupon.maxUses) {
    return { ok: false, reason: 'used_up' };
  }
  return { ok: true, coupon };
}

export interface DiscountResult {
  originalAmount: number;
  discountAmount: number;
  /** Amount the buyer actually pays; never below 1 BDT. */
  payableAmount: number;
}

/**
 * Discount math: percent is floored to whole BDT; flat is capped so
 * the payable amount stays at least 1 BDT (buyer always pays something
 * and submits a real TrxID).
 */
export function calculateDiscount(price: number, coupon: Pick<Coupon, 'type' | 'value'>): DiscountResult {
  const originalAmount = Math.max(0, Math.floor(price));
  let discount = coupon.type === 'percent'
    ? Math.floor((originalAmount * coupon.value) / 100)
    : Math.floor(coupon.value);
  const maxDiscount = Math.max(0, originalAmount - 1);
  discount = Math.min(Math.max(0, discount), maxDiscount);
  return {
    originalAmount,
    discountAmount: discount,
    payableAmount: Math.max(1, originalAmount - discount)
  };
}

/**
 * Redeem one use (called only on admin Approve). Returns the updated
 * coupon, or null when the coupon can no longer be redeemed
 * (inactive/expired/used up/deleted) so the caller can log it.
 * Redeem-once per order is guaranteed by the order status guard:
 * only a pending order can transition to approved, exactly once.
 */
export function redeemCoupon(coupon: Coupon | undefined | null, now: Date = new Date()): Coupon | null {
  const check = validateCoupon(coupon, now);
  if (!check.ok) return null;
  return { ...check.coupon, usedCount: (check.coupon.usedCount || 0) + 1 };
}

/** Remaining uses; null = unlimited. */
export function couponRemainingUses(coupon: Coupon): number | null {
  if (coupon.maxUses === null || coupon.maxUses === undefined) return null;
  return Math.max(0, coupon.maxUses - (coupon.usedCount || 0));
}

/** Parse a positive whole number typed in English or Bengali digits. */
export function parsePositiveInt(text: string): number | null {
  const english = (text || '').replace(/[০-৯]/g, d => String('০১২৩৪৫৬৭৮৯'.indexOf(d))).trim();
  if (!/^\d+$/.test(english)) return null;
  const n = parseInt(english, 10);
  return n > 0 ? n : null;
}
