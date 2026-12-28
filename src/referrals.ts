// ==========================================
// REFERRAL SYSTEM
// Existing client shares https://t.me/<bot>?start=ref_<code>.
// Referee (new buyer) gets 10% off the first purchase, auto-applied.
// On admin Approve, referrer gets a one-time 20% coupon (90 days).
// Pure logic lives here so it can be unit-tested without the server.
// ==========================================

import { calculateDiscount } from './coupons';

/** Referee discount on first purchase. */
export const REFERRAL_REFEREE_PERCENT = 10;
/** Referrer reward coupon discount. */
export const REFERRAL_REWARD_PERCENT = 20;
/** Reward coupon validity in days. */
export const REFERRAL_REWARD_EXPIRY_DAYS = 90;

export type ReferralStatus = 'pending' | 'completed';

export interface ReferralRecord {
  id: string;
  /** Client who shared the link. */
  referrerClientId: string;
  referrerChatId: string;
  referralCode: string;
  /** New buyer who arrived via the link. One record per referee. */
  refereeChatId: string;
  refereeName?: string;
  status: ReferralStatus;
  createdAt: string;
  completedAt?: string;
  /** Order that completed the referral (admin-approved). */
  orderId?: string;
  /** One-time 20% coupon issued to the referrer on completion. */
  rewardCouponCode?: string;
}

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no confusing 0/O/1/I/L

/**
 * Stable referral code for a client, derived from the client id so it
 * never changes across restarts. 6 chars from a 31-char alphabet.
 * The server checks for collisions against other clients and appends
 * a suffix if ever needed before persisting.
 */
export function generateReferralCode(clientId: string): string {
  const seed = String(clientId || '').trim();
  let hash = 0x811c9dc5; // FNV-1a offset basis
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  let code = '';
  let h = hash;
  for (let i = 0; i < 6; i++) {
    code += CODE_ALPHABET[h % CODE_ALPHABET.length];
    h = Math.floor(h / CODE_ALPHABET.length) + Math.imul(hash, i + 7) >>> 0;
  }
  return code;
}

export function normalizeReferralCode(raw: string): string {
  return (raw || '').trim().toUpperCase();
}

/** Parse "/start ref_ABC123" (also "/start@BotName ref_ABC123"). */
export function parseReferralStart(text: string): string | null {
  const match = (text || '').trim().match(/^\/start(?:@[A-Za-z0-9_]+)?\s+ref_([A-Za-z0-9_-]{3,20})$/i);
  return match ? normalizeReferralCode(match[1]) : null;
}

export type ReferralRejectReason = 'self' | 'existing_client' | 'already_completed';

export type ReferralEligibility =
  | { ok: true }
  | { ok: false; reason: ReferralRejectReason };

/**
 * Can this referee be recorded / discounted?
 * - No self-referral.
 * - Existing clients cannot be referees (first purchase only).
 * - A referee who already completed a referral cannot repeat.
 * A still-pending record for the same referee is fine (first referrer wins).
 */
export function checkReferralEligibility(input: {
  referrerChatId: string;
  refereeChatId: string;
  refereeIsExistingClient: boolean;
  existingRecord?: ReferralRecord | null;
}): ReferralEligibility {
  if (String(input.referrerChatId).trim() === String(input.refereeChatId).trim()) {
    return { ok: false, reason: 'self' };
  }
  if (input.refereeIsExistingClient) {
    return { ok: false, reason: 'existing_client' };
  }
  if (input.existingRecord && input.existingRecord.status === 'completed') {
    return { ok: false, reason: 'already_completed' };
  }
  return { ok: true };
}

export function createReferralRecord(input: {
  referrerClientId: string;
  referrerChatId: string;
  referralCode: string;
  refereeChatId: string;
  refereeName?: string;
}, now: Date = new Date()): ReferralRecord {
  return {
    id: 'ref_' + now.getTime().toString(36) + Math.random().toString(36).slice(2, 6),
    referrerClientId: input.referrerClientId,
    referrerChatId: String(input.referrerChatId).trim(),
    referralCode: normalizeReferralCode(input.referralCode),
    refereeChatId: String(input.refereeChatId).trim(),
    refereeName: input.refereeName || undefined,
    status: 'pending',
    createdAt: now.toISOString()
  };
}

/**
 * Mark a referral completed (admin Approve). Returns null when it was
 * already completed, so the reward coupon is issued exactly once.
 */
export function completeReferral(
  record: ReferralRecord,
  orderId: string,
  rewardCouponCode: string,
  now: Date = new Date()
): ReferralRecord | null {
  if (record.status === 'completed') return null;
  return {
    ...record,
    status: 'completed',
    completedAt: now.toISOString(),
    orderId,
    rewardCouponCode
  };
}

export interface ChosenDiscount {
  source: 'coupon' | 'referral' | 'none';
  originalAmount: number;
  discountAmount: number;
  payableAmount: number;
}

/**
 * Referral 10% and a coupon never stack: the bigger discount wins.
 * Ties go to the referral (the coupon stays unused for later).
 */
export function chooseDiscount(
  price: number,
  couponDiscountAmount: number | null,
  referralEligible: boolean
): ChosenDiscount {
  const referral = referralEligible
    ? calculateDiscount(price, { type: 'percent', value: REFERRAL_REFEREE_PERCENT })
    : null;
  const couponDiscount = couponDiscountAmount && couponDiscountAmount > 0
    ? Math.min(Math.floor(couponDiscountAmount), Math.max(0, Math.floor(price) - 1))
    : 0;

  if (referral && referral.discountAmount >= couponDiscount && referral.discountAmount > 0) {
    return { source: 'referral', ...referral };
  }
  if (couponDiscount > 0) {
    const originalAmount = Math.max(0, Math.floor(price));
    return {
      source: 'coupon',
      originalAmount,
      discountAmount: couponDiscount,
      payableAmount: Math.max(1, originalAmount - couponDiscount)
    };
  }
  if (referral) return { source: 'referral', ...referral };
  const originalAmount = Math.max(0, Math.floor(price));
  return { source: 'none', originalAmount, discountAmount: 0, payableAmount: Math.max(1, originalAmount) };
}

/** Unique-looking reward coupon code, e.g. "REF20-K7QX2M". */
export function generateRewardCouponCode(suffix: string): string {
  const clean = (suffix || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'BONUS';
  return `REF${REFERRAL_REWARD_PERCENT}-${clean}`;
}

export interface ReferralStats {
  /** Referees who arrived via the link. */
  arrived: number;
  /** Referees whose first order was approved. */
  purchased: number;
  /** Reward coupons earned. */
  rewardCoupons: string[];
}

export function referralStats(records: ReferralRecord[], referrerClientId: string): ReferralStats {
  const mine = records.filter(r => r.referrerClientId === referrerClientId);
  const completed = mine.filter(r => r.status === 'completed');
  return {
    arrived: mine.length,
    purchased: completed.length,
    rewardCoupons: completed.map(r => r.rewardCouponCode).filter((c): c is string => !!c)
  };
}
