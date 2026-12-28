// ==========================================
// PAYMENT ORDER SYSTEM (bKash / Nagad, manual verification)
// Buyer pays via Send Money, submits TrxID, admin approves/rejects.
// Pure logic lives here so it can be unit-tested without the server.
// ==========================================

export type OrderStatus = 'pending' | 'approved' | 'rejected';

export interface PaymentOrder {
  id: string;
  buyerChatId: string;
  buyerName: string;
  buyerUsername?: string;
  packageId: string;
  packageName: string;
  /** Amount the buyer actually pays (after coupon discount, if any). */
  amount: number;
  /** Coupon code applied to this order, if any. */
  couponCode?: string;
  /** Package price before discount (only when a coupon was applied). */
  originalAmount?: number;
  /** Discount given by the coupon in BDT (only when applied). */
  discountAmount?: number;
  /** Referral code the buyer arrived with, if any (see src/referrals.ts). */
  referredByCode?: string;
  /** Referrer's chat id; reward coupon goes here on Approve. */
  referredByChatId?: string;
  /** Referral discount actually given in BDT (0/absent if a bigger coupon won). */
  referralDiscountAmount?: number;
  trxId: string;
  senderNumber?: string;
  status: OrderStatus;
  /** True when this TrxID already appeared on an earlier order. */
  duplicateTrxId?: boolean;
  createdAt: string;
  decidedAt?: string;
}

export interface ParsedPaymentReply {
  trxId: string;
  senderNumber?: string;
}

/**
 * Loose TrxID validation: 6-20 alphanumeric characters with at least
 * one digit (bKash/Nagad TrxIDs look like e.g. "9HX7K2LM4P").
 * Rejects plain words, phone numbers alone, and garbage.
 */
export function isValidTrxId(value: string): boolean {
  const v = (value || '').trim();
  if (!/^[A-Za-z0-9]{6,20}$/.test(v)) return false;
  if (!/[0-9]/.test(v)) return false;
  if (/^01[3-9]\d{8}$/.test(v)) return false; // that's a phone number, not a TrxID
  return true;
}

/**
 * Parse a buyer's reply: one message containing the TrxID and,
 * optionally, the number they sent money from (01XXXXXXXXX or +8801...).
 * Returns null when no valid TrxID is found.
 */
export function parsePaymentReply(text: string): ParsedPaymentReply | null {
  const raw = (text || '').trim();
  if (!raw) return null;

  const phoneMatch = raw.match(/(?:\+?880|0)1[3-9]\d{8}/);
  const senderNumber = phoneMatch
    ? '0' + phoneMatch[0].replace(/^\+?880/, '').replace(/^0/, '')
    : undefined;

  const tokens = raw.split(/[\s,;|]+/).map(t => t.replace(/[^A-Za-z0-9+]/g, '')).filter(Boolean);
  for (const token of tokens) {
    if (phoneMatch && token.replace(/^\+/, '') === phoneMatch[0].replace(/^\+/, '')) continue;
    if (isValidTrxId(token)) {
      return { trxId: token.toUpperCase(), senderNumber };
    }
  }
  return null;
}

/** Has this TrxID already been used on another order? (case-insensitive) */
export function isDuplicateTrxId(orders: PaymentOrder[], trxId: string, excludeOrderId?: string): boolean {
  const target = (trxId || '').trim().toUpperCase();
  if (!target) return false;
  return orders.some(o => o.id !== excludeOrderId && (o.trxId || '').trim().toUpperCase() === target);
}

/**
 * Order state transition guard: only pending orders can be decided.
 * Returns the updated order, or null when the transition is not allowed
 * (already approved/rejected) so double-approve is a no-op.
 */
export function decideOrder(
  order: PaymentOrder,
  decision: 'approved' | 'rejected',
  now: Date = new Date()
): PaymentOrder | null {
  if (order.status !== 'pending') return null;
  return { ...order, status: decision, decidedAt: now.toISOString() };
}

export function createOrder(input: {
  buyerChatId: string;
  buyerName: string;
  buyerUsername?: string;
  packageId: string;
  packageName: string;
  /** Amount the buyer actually pays (after coupon discount, if any). */
  amount: number;
  /** Coupon code applied to this order, if any. */
  couponCode?: string;
  /** Package price before discount (only when a coupon was applied). */
  originalAmount?: number;
  /** Discount given by the coupon in BDT (only when applied). */
  discountAmount?: number;
  /** Referral code the buyer arrived with, if any (see src/referrals.ts). */
  referredByCode?: string;
  /** Referrer's chat id; reward coupon goes here on Approve. */
  referredByChatId?: string;
  /** Referral discount actually given in BDT (0/absent if a bigger coupon won). */
  referralDiscountAmount?: number;
  trxId: string;
  senderNumber?: string;
  duplicateTrxId?: boolean;
}, now: Date = new Date()): PaymentOrder {
  return {
    id: 'ord_' + now.getTime().toString(36) + Math.random().toString(36).slice(2, 6),
    buyerChatId: String(input.buyerChatId).trim(),
    buyerName: input.buyerName || 'User',
    buyerUsername: input.buyerUsername || undefined,
    packageId: input.packageId,
    packageName: input.packageName,
    amount: input.amount,
    couponCode: input.couponCode || undefined,
    originalAmount: input.originalAmount,
    discountAmount: input.discountAmount,
    referredByCode: input.referredByCode || undefined,
    referredByChatId: input.referredByChatId || undefined,
    referralDiscountAmount: input.referralDiscountAmount,
    trxId: input.trxId.trim().toUpperCase(),
    senderNumber: input.senderNumber || undefined,
    status: 'pending',
    duplicateTrxId: !!input.duplicateTrxId,
    createdAt: now.toISOString()
  };
}
