// node dist/shadow.mjs record     RPC_URL (mainnet), CG_PROXY_URL, SHADOW_DIR
// node dist/shadow.mjs summarize  SHADOW_DIR, OUT_DIR (data/shadow-log/<date>-v1)
import { createReadStream, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

import { Chain } from '../chain';
import { type Sample, price, replay } from './replay';
import { RUN_UNTIL, Recorder, type TrialRecord } from './recorder';
import { type Trial, summarize } from './summary';

const HOLD_SLOTS = 50n;
const log = (l: Record<string, unknown>) => console.log(JSON.stringify({ at: new Date().toISOString(), ...l }));
const need = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`${k} is not set`);
  return v;
};

async function record() {
  const chain = new Chain(need('RPC_URL'));
  const genesis = await chain.rpc.getGenesisHash().send();
  if (genesis !== '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d') throw new Error('The shadow log records mainnet only');
  const rec = new Recorder(chain, need('SHADOW_DIR'), Recorder.cgClient(need('CG_PROXY_URL')), log);
  const every = (ms: number, f: () => Promise<void>, name: string) => {
    const run = () => f().catch((e) => log({ event: `${name}_failed`, error: String(e).slice(0, 300) }));
    void run();
    return setInterval(run, ms);
  };
  every(5 * 60_000, () => rec.discover(), 'discover');
  every(60_000, () => rec.start(), 'start');
  every(Number(process.env.SAMPLE_MS ?? 10_000), () => rec.sample(), 'sample');
  log({ event: 'recording', until: new Date(RUN_UNTIL).toISOString() });
}

async function readSamples(dir: string): Promise<Map<string, Sample[]>> {
  const out = new Map<string, Sample[]>();
  const lines = createInterface({ input: createReadStream(join(dir, 'samples.jsonl')) });
  for await (const line of lines) {
    if (!line) continue;
    const x = JSON.parse(line) as { pool: string; slot: string; t: number; balances: string[]; base: string; quote: string; lp: string };
    const list = out.get(x.pool) ?? [];
    list.push({ slot: BigInt(x.slot), t: x.t, balances: x.balances.map(BigInt), base: BigInt(x.base), quote: BigInt(x.quote), lp: BigInt(x.lp) });
    out.set(x.pool, list);
  }
  return out;
}

async function report() {
  const dir = need('SHADOW_DIR');
  const out = need('OUT_DIR');
  mkdirSync(out, { recursive: true });
  const records = JSON.parse(readFileSync(join(dir, 'trials.json'), 'utf8')) as TrialRecord[];
  const samples = await readSamples(dir);
  const rows: string[] = ['pool,mint,start_slot,start_t,watched,from_coingecko,trip_slot,trip_t,floor,window_t,fill_secs,history_truncated'];
  const trials: Trial[] = records.map((r) => {
    const s = samples.get(r.pool) ?? [];
    const watched = r.watched.map((w) => ({ ...w, baseline: BigInt(w.baseline) }));
    const trip = s.length ? replay(watched, s, HOLD_SLOTS, BigInt(r.amount), BigInt(r.lpBaseline)) : null;
    rows.push(
      [r.pool, r.mint, r.startSlot, r.startT, watched.length, watched.filter((w) => w.fromCoinGecko).length, trip?.slot ?? '', trip?.t ?? '', trip?.floor ?? '', trip?.windowT ?? '', trip?.fillSecs ?? '', r.truncated].join(','),
    );
    return {
      pool: r.pool,
      mint: r.mint,
      watched: watched.length,
      startT: s[0]?.t ?? r.startT,
      startPrice: s[0] ? price(s[0]) : 0,
      prices: s.map((x) => ({ t: x.t, price: price(x) })),
      trip,
    };
  });
  const sum = summarize(trials);
  writeFileSync(join(out, 'trials.csv'), rows.join('\n') + '\n');
  writeFileSync(join(out, 'summary.json'), JSON.stringify(sum, null, 2) + '\n');
  const pct = (x: number | null) => (x === null ? 'n/a' : `${(x * 100).toFixed(1)}%`);
  writeFileSync(
    join(out, 'summary.md'),
    `# Shadow log, rule v1

Generated ${new Date().toISOString()} from the recorder's samples
(\`services/keeper/src/shadow\`). Samples are taken every 10 seconds, so the
50-slot hold is counted between samples.

| Measure | Value |
|---|---|
| Pools recorded | ${sum.pools} |
| In the rates (2 or more watched accounts) | ${sum.inRates} |
| Trips | ${sum.trips} |
| Floor met within 30 s | ${pct(sum.fillable30s)} |
| Floor met within 60 s | ${pct(sum.fillable60s)} |
| Median further fall, 1 hour after the exit | ${pct(sum.medianFall1h)} |
| Median further fall, 24 hours after the exit | ${pct(sum.medianFall24h)} |
| False sales (higher 24 hours later) | ${pct(sum.falseSales)} |
| Misses (fell 80% with no trip) | ${sum.misses} |

Median value kept, as a share of the price at the start of the watch:

| Strategy | Kept |
|---|---|
${Object.entries(sum.keptMedian).map(([k, v]) => `| ${k} | ${pct(v)} |`).join('\n')}

Kill rule (protocol): ${sum.kill.triggered ? '**triggered**, the default rule changes before submission' : 'not triggered'}.
The fillable rate in the rule is the 30-second one.
`,
  );
  log({ event: 'summary', out, ...sum });
}

const cmd = process.argv[2];
(cmd === 'record' ? record() : cmd === 'summarize' ? report() : Promise.reject(new Error('record or summarize'))).catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
