// ==========================================
// EXPIRY REMINDER STAGE LOGIC (pure, unit-testable)
// Stages: 3 days before expiry, 1 day before expiry, and expired.
// Day counting uses Asia/Dhaka calendar days (the clients are in
// Bangladesh), so "3 days left" flips at Dhaka midnight, not UTC.
// The expired stage fires once the expiry instant has passed.
// ==========================================

export type ReminderStage = '3d' | '1d' | 'expired';

/** Stages in urgency order (least -> most urgent). */
export const REMINDER_STAGES: ReminderStage[] = ['3d', '1d', 'expired'];

/** Sent markers stored on the client record, keyed by `${expiryDateDhaka}:${stage}`. */
export type ReminderMarkers = Record<string, boolean>;

export interface ReminderDecision {
  stage: ReminderStage;
  /** Dhaka calendar days until the expiry date; 0 on the expiry date, negative after. */
  daysRemaining: number;
  /** Marker key for this stage + expiry date. */
  markerKey: string;
  /** Earlier stages that were missed and should be marked skipped after sending. */
  skippedStages: ReminderStage[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

const dhakaDateFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Dhaka',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

/** Asia/Dhaka calendar date of `date` as 'YYYY-MM-DD'. */
export function dhakaDateString(date: Date): string {
  return dhakaDateFmt.format(date);
}

/** Whole-day number for a 'YYYY-MM-DD' date, for calendar-day subtraction. */
function dayNumber(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / DAY_MS);
}

export function reminderMarkerKey(expiresAtIso: string, stage: ReminderStage): string {
  return `${dhakaDateString(new Date(expiresAtIso))}:${stage}`;
}

/**
 * Decide which reminder (if any) to send now.
 * Returns null for legacy/lifetime clients (no expiry), unparseable
 * expiry, more than 3 Dhaka calendar days remaining, or when the
 * applicable stage was already sent for this expiry date.
 * Catch-up: if earlier stages were missed (server down), only the
 * most urgent applicable stage is returned; the missed ones come
 * back in `skippedStages` so they can be marked and never fire late.
 */
export function selectReminderStage(
  now: Date,
  expiresAt: string | null | undefined,
  sent: ReminderMarkers | undefined
): ReminderDecision | null {
  if (!expiresAt) return null; // legacy / lifetime never expire
  const expiry = new Date(expiresAt);
  if (Number.isNaN(expiry.getTime())) return null;

  const daysRemaining = dayNumber(dhakaDateString(expiry)) - dayNumber(dhakaDateString(now));

  let applicable: ReminderStage | null = null;
  if (now.getTime() >= expiry.getTime()) {
    applicable = 'expired';
  } else if (daysRemaining <= 1) {
    applicable = '1d';
  } else if (daysRemaining <= 3) {
    applicable = '3d';
  }
  if (!applicable) return null;

  const markers = sent || {};
  if (markers[reminderMarkerKey(expiresAt, applicable)]) return null;

  const idx = REMINDER_STAGES.indexOf(applicable);
  const skippedStages = REMINDER_STAGES.slice(0, idx).filter(
    s => !markers[reminderMarkerKey(expiresAt, s)]
  );

  return {
    stage: applicable,
    daysRemaining,
    markerKey: reminderMarkerKey(expiresAt, applicable),
    skippedStages
  };
}

/**
 * Return a new marker map with `stage` and every earlier stage for
 * this expiry date marked sent/skipped. Markers for other expiry
 * dates are preserved, so renewing (new expiry date) naturally
 * re-arms all stages.
 */
export function applyReminderMarkers(
  sent: ReminderMarkers | undefined,
  expiresAt: string,
  stage: ReminderStage
): ReminderMarkers {
  const next: ReminderMarkers = { ...(sent || {}) };
  const idx = REMINDER_STAGES.indexOf(stage);
  for (const s of REMINDER_STAGES.slice(0, idx + 1)) {
    next[reminderMarkerKey(expiresAt, s)] = true;
  }
  return next;
}
