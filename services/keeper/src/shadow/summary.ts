// The measures and the kill rule of docs/shadow-log-protocol.md, from the
// replayed trials. Pure, so the published numbers can be recomputed.
import type { Trip } from './replay';
import { MIN_WATCHED_FOR_RATES } from './watchlist';

export type PricePoint = { t: number; price: number };

export type Trial = {
  pool: string;
  mint: string;
  watched: number;
  startT: number;
  startPrice: number;
  /** Price samples from the start of the watch to the end of the run. */
  prices: PricePoint[];
  trip: Trip | null;
};

export const STOP_LOSS = 0.7;
export const KILL = { fillable: 0.7, medianFall: 0.2, falseSales: 0.4 };

/** Price at or just after `t`; the last price if the run ended first. */
export function priceAt(prices: PricePoint[], t: number): number | null {
  if (prices.length === 0) return null;
  return (prices.find((p) => p.t >= t) ?? prices[prices.length - 1]).price;
}

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
const share = (n: number, d: number) => (d === 0 ? null : n / d);

/** Deterministic random numbers, so the random-exit baseline can be rerun. */
export function rng(seed: number) {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}

export function summarize(all: Trial[], seed = 20261206) {
  const trials = all.filter((t) => t.watched >= MIN_WATCHED_FOR_RATES && t.prices.length > 0);
  const trips = trials.filter((t) => t.trip);
  const windowed = trips.filter((t) => t.trip!.windowT !== null);
  const fill30 = windowed.filter((t) => t.trip!.fillSecs !== null && t.trip!.fillSecs <= 30).length;
  const fill60 = windowed.filter((t) => t.trip!.fillSecs !== null && t.trip!.fillSecs <= 60).length;

  const exits = trips.filter((t) => t.trip!.exitPrice !== null);
  const fall = (t: Trial, after: number) => {
    const exit = t.trip!.exitPrice!;
    const later = priceAt(t.prices, (t.trip!.windowT ?? t.trip!.t) + t.trip!.fillSecs! + after)!;
    return (exit - later) / exit;
  };
  const fall1h = exits.map((t) => fall(t, 3600));
  const fall24h = exits.map((t) => fall(t, 86_400));
  const falseSales = exits.filter((t) => fall(t, 86_400) < 0).length;
  const misses = trials.filter((t) => !t.trip && Math.min(...t.prices.map((p) => p.price)) <= t.startPrice * 0.2).length;

  // Value kept per strategy: exit price over start price (hold: last price).
  const kept = (exitPrice: number | null, t: Trial) => (exitPrice ?? t.prices[t.prices.length - 1].price) / t.startPrice;
  const tripOffsets = exits.map((t) => t.trip!.t - t.startT);
  const draw = rng(seed);
  const strategies = {
    tellslip: trials.map((t) => kept(t.trip?.exitPrice ?? null, t)),
    stop_loss_30: trials.map((t) => kept(t.prices.find((p) => p.price <= t.startPrice * STOP_LOSS)?.price ?? null, t)),
    random_exit: trials.map((t) => {
      if (tripOffsets.length === 0) return kept(null, t);
      return kept(priceAt(t.prices, t.startT + tripOffsets[Math.floor(draw() * tripOffsets.length)]), t);
    }),
    hold: trials.map((t) => kept(null, t)),
  };

  const fillable30 = share(fill30, windowed.length);
  const medianFall24h = median(fall24h);
  const falseShare = share(falseSales, exits.length);
  const kill = {
    fillable: fillable30 !== null && fillable30 < KILL.fillable,
    medianFall: medianFall24h !== null && medianFall24h < KILL.medianFall,
    falseSales: falseShare !== null && falseShare > KILL.falseSales,
  };
  return {
    pools: all.length,
    inRates: trials.length,
    leftOut: all.length - trials.length,
    trips: trips.length,
    fillable30s: fillable30,
    fillable60s: share(fill60, windowed.length),
    medianFall1h: median(fall1h),
    medianFall24h,
    falseSales: falseShare,
    misses,
    keptMedian: Object.fromEntries(Object.entries(strategies).map(([k, v]) => [k, median(v)])),
    kill: { ...kill, triggered: kill.fillable || kill.medianFall || kill.falseSales },
  };
}
