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

// ==========================================
// ADMIN PRICE OVERRIDES (edited from the Telegram bot)
// PACKAGES above holds the default prices. The admin can override the
// price / strike price per package; overrides persist in
// data/packagePrices.json + Firebase settings/packagePrices.
// Only new purchases see the new prices; existing orders/clients keep
// whatever they already paid.
// ==========================================

export interface PackagePriceOverride {
  price: number;
  /** Offer strike-through price; null = no offer shown. */
  strikePrice: number | null;
}

/** Keyed by package id. Missing id = use the default price. */
export type PackagePriceOverrides = Record<string, PackagePriceOverride>;

export const MAX_PACKAGE_PRICE = 100000;

export function isValidPackagePrice(price: number): boolean {
  return Number.isInteger(price) && price >= 1 && price <= MAX_PACKAGE_PRICE;
}

/** Strike price must be null (no offer) or >= price (and within the cap). */
export function isValidStrikePrice(price: number, strikePrice: number | null): boolean {
  if (strikePrice === null) return true;
  return Number.isInteger(strikePrice) && strikePrice >= price && strikePrice <= MAX_PACKAGE_PRICE;
}

/**
 * Parse a price typed by the admin: English or Bengali digits,
 * optional commas / ৳ sign. Returns null for anything else
 * (decimals, negatives, text, out of range). "0" returns 0 so the
 * strike-price step can treat it as "no offer".
 */
export function parsePriceInput(text: string): number | null {
  const english = (text || '')
    .replace(/[০-৯]/g, d => String('০১২৩৪৫৬৭৮৯'.indexOf(d)))
    .replace(/[,\s৳]/g, '')
    .trim();
  if (!/^\d+$/.test(english)) return null;
  const n = parseInt(english, 10);
  return n <= MAX_PACKAGE_PRICE ? n : null;
}

/** Package with its effective (override or default) prices applied. */
export function resolvePackage(pkg: PackageDef, overrides?: PackagePriceOverrides | null): PackageDef {
  const override = overrides?.[pkg.id];
  if (!override || !isValidPackagePrice(override.price)) return pkg;
  return {
    ...pkg,
    price: override.price,
    strikePrice: isValidStrikePrice(override.price, override.strikePrice ?? null)
      ? (override.strikePrice ?? null)
      : null
  };
}

export function resolvePackages(overrides?: PackagePriceOverrides | null): PackageDef[] {
  return PACKAGES.map(pkg => resolvePackage(pkg, overrides));
}

export function resolvePackageById(
  packageId?: string | null,
  overrides?: PackagePriceOverrides | null
): PackageDef | undefined {
  const pkg = getPackageById(packageId);
  return pkg ? resolvePackage(pkg, overrides) : undefined;
}

/**
 * Clean untrusted override data (file / Firebase): keep only known
 * package ids with a valid price; an invalid strike becomes null.
 */
export function sanitizePackagePriceOverrides(raw: unknown): PackagePriceOverrides {
  const clean: PackagePriceOverrides = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return clean;
  for (const pkg of PACKAGES) {
    const entry = (raw as Record<string, unknown>)[pkg.id];
    if (!entry || typeof entry !== 'object') continue;
    const price = Number((entry as PackagePriceOverride).price);
    if (!isValidPackagePrice(price)) continue;
    const rawStrike = (entry as PackagePriceOverride).strikePrice;
    const strikePrice = rawStrike === null || rawStrike === undefined ? null : Number(rawStrike);
    clean[pkg.id] = {
      price,
      strikePrice: strikePrice !== null && isValidStrikePrice(price, strikePrice) ? strikePrice : null
    };
  }
  return clean;
}

/** New overrides map with one package's prices set (input validated by caller). */
export function applyPriceOverride(
  overrides: PackagePriceOverrides,
  packageId: string,
  price: number,
  strikePrice: number | null
): PackagePriceOverrides {
  return { ...overrides, [packageId]: { price, strikePrice } };
}

export function hasPriceOverrides(overrides?: PackagePriceOverrides | null): boolean {
  return !!overrides && Object.keys(sanitizePackagePriceOverrides(overrides)).length > 0;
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
