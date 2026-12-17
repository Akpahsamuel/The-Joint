import { config } from '../config';

/**
 * Client-side bounds copied from realm/r/joint/town (market.gno, listings.gno,
 * farm.gno, shop.gno, townmath/season.gno). The realm stays the authority.
 */

export const GOOD_ALE = 0;
export const GOOD_GRAIN = 1;
export const GOOD_HOPS = 2;
export const GOOD_MEAD = 3;

export const MIN_BUY_QTY = 1;
export const MAX_BUY_QTY = 100;
export const MIN_LISTING_QTY = 1;
export const MAX_LISTING_QTY = 200;
export const MIN_LISTING_PRICE_CG = 50;
export const MAX_LISTING_PRICE_CG = 2000;
export const CROP_GRAIN = 0;
export const CROP_HOPS = 1;
export const LISTINGS_PAGE = 10;
export const MAX_LISTINGS_PAGE = 50;

/** Fallback when api/town has not loaded. Matches ShopPrice. */
export const SHOP_PRICE_UGNOT = {
  neon: 2_000_000,
  floor: 5_000_000,
  pack: 3_000_000,
} as const;

export type ShopItem = keyof typeof SHOP_PRICE_UGNOT;

/** Rank 1..10 shares of a board pot, basis points. Sums to 10000. */
export const PAYOUT_BPS = [3000, 2000, 1400, 1000, 800, 600, 450, 300, 250, 200] as const;

export const MSG_QTY = 'town: quantity must be 1 to 100';
export const MSG_LISTING_QTY = 'town: listing quantity must be 1 to 200';
export const MSG_LISTING_PRICE = 'town: listing price must be 50 to 2000 centigold';
export const MSG_GRAIN_HOPS = 'town: grain and hops only';
export const MSG_CROP = 'town: crop must be 0 (grain) or 1 (hops)';
export const MSG_NEED_GNOT = `You need more ${config.gnotWord} at this address. Gold cannot be bought or cashed out.`;

export function parseIntInRange(raw: string, min: number, max: number): number | null {
  const s = raw.trim();
  if (!/^-?\d+$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isSafeInteger(n) || n < min || n > max) return null;
  return n;
}

export function validateTownQty(qty: number): string | null {
  if (!Number.isInteger(qty) || qty < MIN_BUY_QTY || qty > MAX_BUY_QTY) return MSG_QTY;
  return null;
}

export function validateListingQty(qty: number): string | null {
  if (!Number.isInteger(qty) || qty < MIN_LISTING_QTY || qty > MAX_LISTING_QTY) return MSG_LISTING_QTY;
  return null;
}

export function validateListingPrice(priceCg: number): string | null {
  if (!Number.isInteger(priceCg) || priceCg < MIN_LISTING_PRICE_CG || priceCg > MAX_LISTING_PRICE_CG) {
    return MSG_LISTING_PRICE;
  }
  return null;
}

export function validateGrainOrHops(good: number): string | null {
  if (good !== GOOD_GRAIN && good !== GOOD_HOPS) return MSG_GRAIN_HOPS;
  return null;
}

export function validateCrop(crop: number): string | null {
  if (crop !== CROP_GRAIN && crop !== CROP_HOPS) return MSG_CROP;
  return null;
}

export function shopPriceUgnot(
  shop: { neon?: number; floor?: number; pack?: number } | undefined,
  item: ShopItem,
): number {
  const fromTown = shop?.[item];
  if (typeof fromTown === 'number' && Number.isFinite(fromTown) && fromTown > 0) return fromTown;
  return SHOP_PRICE_UGNOT[item];
}

/** Null when the send may proceed. Refuses when balance is below the shop price. */
export function shopRefusal(balanceUgnot: number | undefined, priceUgnot: number): string | null {
  if (balanceUgnot === undefined || !Number.isFinite(balanceUgnot) || balanceUgnot < priceUgnot) {
    return MSG_NEED_GNOT;
  }
  return null;
}

/** Floor share of pot for rank 1..10. Rank outside that range pays 0. */
export function prizeUgnot(potUgnot: number, rank: number): number {
  if (!Number.isInteger(rank) || rank < 1 || rank > 10 || potUgnot <= 0) return 0;
  return Math.floor((potUgnot * PAYOUT_BPS[rank - 1]!) / 10_000);
}

export function listingsPath(offset: number, count: number): string {
  const off = Number.isInteger(offset) && offset > 0 ? offset : 0;
  let n = Number.isInteger(count) ? count : LISTINGS_PAGE;
  if (n < 1) n = 1;
  if (n > MAX_LISTINGS_PAGE) n = MAX_LISTINGS_PAGE;
  return `api/listings/${off}/${n}`;
}

export function nextListingsOffset(offset: number, page: number, total: number): number {
  const off = offset > 0 ? offset : 0;
  const step = page > 0 ? page : LISTINGS_PAGE;
  const next = off + step;
  if (total >= 0 && next >= total) return off;
  return next;
}

export function prevListingsOffset(offset: number, page: number): number {
  const off = offset > 0 ? offset : 0;
  const step = page > 0 ? page : LISTINGS_PAGE;
  return Math.max(0, off - step);
}
