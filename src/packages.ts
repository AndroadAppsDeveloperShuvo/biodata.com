// ==========================================
// PACKAGE / EXPIRY SYSTEM (single source of truth)
// All packages have identical features; only the duration differs.
// ==========================================

export interface PackageDef {
  id: string;
  name: string;
  /** Duration in months; null means lifetime. */
  durationMonths: number | null;
  durationLabel: string;
  price: number;
  /** Offer strike-through price shown to buyers; null when there is no offer. */
  strikePrice: number | null;
}

export const PACKAGES: PackageDef[] = [
  { id: 'starter_1m', name: 'Starter', durationMonths: 1, durationLabel: '১ মাস', price: 150, strikePrice: null },
  { id: 'starter_3m', name: 'Starter', durationMonths: 3, durationLabel: '৩ মাস', price: 300, strikePrice: null },
  { id: 'basic_6m', name: 'Basic', durationMonths: 6, durationLabel: '৬ মাস', price: 499, strikePrice: 899 },
  { id: 'pro_1y', name: 'Pro', durationMonths: 12, durationLabel: '১ বছর', price: 899, strikePrice: 999 },
  { id: 'premium_lifetime', name: 'Premium', durationMonths: null, durationLabel: 'লাইফটাইম', price: 999, strikePrice: 1499 }
];

export function getPackageById(packageId?: string | null): PackageDef | undefined {
  if (!packageId) return undefined;
  return PACKAGES.find(p => p.id === packageId);
}

/** Package fields stored on a ClientRecord. All optional for legacy clients. */
export interface ClientPackageFields {
  packageId?: string;
  packageName?: string;
  packageStartedAt?: string;
  /** ISO date string, or null for lifetime. Undefined = legacy client. */
  packageExpiresAt?: string | null;
}

/**
 * Compute the expiry ISO string for a package starting at `from`.
 * Returns null for lifetime packages. Month-end safe
 * (e.g. Jan 31 + 1 month = Feb 28, not Mar 3).
 */
export function computePackageExpiry(pkg: PackageDef, from: Date = new Date()): string | null {
  if (pkg.durationMonths === null) return null;
  const result = new Date(from.getTime());
  const day = result.getDate();
  result.setDate(1);
  result.setMonth(result.getMonth() + pkg.durationMonths);
  const lastDayOfTargetMonth = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(day, lastDayOfTargetMonth));
  return result.toISOString();
}

/** Build the package fields to store on a client when a package is assigned/renewed. */
export function buildPackageFields(
  pkg: PackageDef,
  from: Date = new Date()
): Required<ClientPackageFields> {
  return {
    packageId: pkg.id,
    packageName: pkg.name,
    packageStartedAt: from.toISOString(),
    packageExpiresAt: computePackageExpiry(pkg, from)
  };
}

export type PackageStatusKind = 'legacy' | 'lifetime' | 'active' | 'expiring_soon' | 'expired';

export interface PackageStatus {
  kind: PackageStatusKind;
  /** Whole days remaining (ceil); null for legacy/lifetime. Negative when expired. */
  daysRemaining: number | null;
  expiresAt: string | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Status of a client's package.
 * Legacy clients (no package fields at all) and lifetime clients never expire.
 */
export function getPackageStatus(
  client: ClientPackageFields,
  now: Date = new Date()
): PackageStatus {
  const hasPackage = !!(client.packageId || client.packageName || client.packageStartedAt);
  if (!hasPackage && client.packageExpiresAt === undefined) {
    return { kind: 'legacy', daysRemaining: null, expiresAt: null };
  }
  if (!client.packageExpiresAt) {
    return { kind: 'lifetime', daysRemaining: null, expiresAt: null };
  }
  const expiryMs = new Date(client.packageExpiresAt).getTime();
  if (Number.isNaN(expiryMs)) {
    // Unparseable expiry: never suddenly lock a client out.
    return { kind: 'legacy', daysRemaining: null, expiresAt: null };
  }
  const diffMs = expiryMs - now.getTime();
  const daysRemaining = Math.ceil(diffMs / DAY_MS);
  if (diffMs <= 0) {
    return { kind: 'expired', daysRemaining, expiresAt: client.packageExpiresAt };
  }
  if (daysRemaining <= 3) {
    return { kind: 'expiring_soon', daysRemaining, expiresAt: client.packageExpiresAt };
  }
  return { kind: 'active', daysRemaining, expiresAt: client.packageExpiresAt };
}

export function isClientExpired(client: ClientPackageFields, now: Date = new Date()): boolean {
  return getPackageStatus(client, now).kind === 'expired';
}
