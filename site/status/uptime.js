// Reads data/canary/uptime.jsonl from the uptime-data branch (written every
// hour by .github/workflows/uptime.yml) and turns it into the rows of the
// status page. One line per check: { at, check, http, body }.

/** What each check is, in the order the page lists them. */
export const CHECKS = [
  { check: 'worker', name: 'Worker', what: 'CoinGecko proxy and sign-in' },
  { check: 'keeper', name: 'Keeper', what: 'watches guards and sends the sales' },
  { check: 'canary', name: 'Devnet canary', what: 'arms a practice guard and sells it' },
];

const HOUR = 3_600_000;
/** A check older than this is reported as missing, not as up. */
export const STALE_MS = 2 * HOUR;
/** A keeper whose last tick is older than this, at probe time, was not ticking. */
export const TICK_MS = 5 * 60_000;

/** The lines that parse and carry a check name and a time; the rest are skipped. */
export function parseLines(text) {
  const out = [];
  for (const line of text.split('\n')) {
    try {
      const v = JSON.parse(line);
      if (typeof v.check === 'string' && !Number.isNaN(Date.parse(v.at))) out.push(v);
    } catch {
      // a blank or broken line is skipped; the next hour writes a new one
    }
  }
  return out;
}

/** Whether one probe found the service working. */
export function isUp(entry) {
  if (entry.http !== 200) return false;
  const body = entry.body;
  if (entry.check === 'worker') return body?.ok === true;
  if (entry.check === 'keeper') {
    const at = Date.parse(body?.last?.at);
    return Date.parse(entry.at) - at <= TICK_MS;
  }
  if (entry.check === 'canary') return body?.canary?.ok === true;
  return false;
}

/** A short fact about one probe: the HTTP code when down, the canary's time when up. */
export function detail(entry) {
  if (entry.http !== 200) return entry.http === 0 ? 'No answer' : `HTTP ${entry.http}`;
  const canary = entry.body?.canary;
  if (entry.check === 'canary' && canary) {
    return canary.ok ? `Sold in ${canary.seconds} s` : `Failed: ${String(canary.error ?? 'no reason given').slice(0, 120)}`;
  }
  if (entry.check === 'keeper' && !isUp(entry)) return 'Last tick too old';
  return '';
}

function ago(ms) {
  const minutes = Math.round(ms / 60_000);
  return minutes < 90 ? `${minutes} min ago` : `${Math.round(minutes / 60)} h ago`;
}

/** One row per check that has ever reported, in the order of CHECKS. */
export function rows(entries, now) {
  const out = [];
  for (const { check, name, what } of CHECKS) {
    const mine = entries.filter((e) => e.check === check);
    if (mine.length === 0) continue;
    const last = mine.reduce((a, b) => (Date.parse(b.at) >= Date.parse(a.at) ? b : a));
    const age = now - Date.parse(last.at);
    const day = mine.filter((e) => now - Date.parse(e.at) <= 24 * HOUR);
    const state = age > STALE_MS ? 'stale' : isUp(last) ? 'up' : 'down';
    out.push({
      check,
      name,
      what,
      state,
      label: state === 'stale' ? 'No recent check' : state === 'up' ? 'Up' : 'Down',
      detail: detail(last),
      checked: ago(age),
      day: `${day.filter(isUp).length} of ${day.length} checks up in the last 24 h`,
    });
  }
  return out;
}
