# Shadow log protocol

The shadow log answers one question before anyone trusts Tellslip with money:
on new Solana tokens, do the watched wallets move before the price does, and
does leaving on their move keep more than a plain stop-loss?

The rule below is registered before the data exists. Status: **frozen** on
6 December 2026, variant `v1`. The commit that froze it and the sha256 of this
file are in `data/shadow-log/PREREGISTRATION.md`, and the commit hash is
published on X. Any later change is a separate variant with its own hash, and
both are reported.

## Universe

- Every new pool on PumpSwap or Raydium CPMM with at least 20,000 USD in
  reserve, found through the CoinGecko pools megafilter (newest first), from the
  freeze until 15 December 2026, 20:00 UTC.
- The watch starts 15 minutes after the pool's first trade, the time a buyer
  typically arms.
- For each pool, the default watch list a guard would get at that moment, with
  the source of each wallet (below).

## The default watch list

At most 12 token accounts, the program's limit. Pools, programs, burn and
exchange addresses are never watched.

| Class | Who | At most |
|---|---|---|
| Insider cluster | The pool creator; wallets that received the token from the creator or the mint authority before the first trade; buyers in the pool's first two slots | 4, largest balance first |
| Early buyers | Of the 20 largest holders at the start of the watch, those whose first buy came within 30 minutes of the first trade, at no more than twice the opening price | 8, largest balance first |

The largest holders come from CoinGecko `top_holders`; when it has no answer,
from the token's largest accounts on chain. Each wallet's first buy and price
come from chain data, never from CoinGecko. A pool with fewer than 2 watched
accounts is recorded and left out of the rates.

## The rule

The same constants as the program (`programs/tellslip/src/constants.rs`):

| Parameter | Value | Constant |
|---|---|---|
| Insider cluster | trips at a 25% fall of the class balance | `INSIDER_FALL_BPS` 2500 |
| Early buyers | trip when 2 or more sell at least 90% | `EARLY_EXITS_NEEDED` 2, `EARLY_EXIT_BPS` 9000 |
| Early buyers | or the class balance falls 50% | `EARLY_FALL_BPS` 5000 |
| Hold | the condition holds for 50 slots before the window opens | config `hold_slots` 50 |
| LP | trips at a 20% fall of LP supply below the baseline | `LP_FALL_BPS` 2000 |
| Price window | average of at least 3 checkpoints after the trip, floor 94% of fair | `MIN_CHECKPOINTS` 3, `FLOOR_BPS` 9400 |
| Watch length | 30 days, cut at the end of the run | `GUARD_LIFETIME_SECS` |

The keeper replays the rule on every slot from vault balances; no transaction is
sent.

## Compared with

On the same pools, at the same moments:

- **Stop-loss −30%** from the price at the start of the watch.
- **Random exit**: a sale at a random moment drawn from the same distribution
  of times as the trips.
- **Hold**: no sale.

## What is measured

- Trips, and the fillable rate: the share of trips where the floor could have
  been met within 30 s and within 60 s.
- Further fall of the price 1 hour and 24 hours after the exit (or at the end
  of the run, if sooner).
- False sales: trips on tokens whose price 24 hours later is higher than at the
  exit.
- Misses: tokens that fell 80% or more with no trip.

## Kill rule

If the fillable rate is below 70%, the median further fall below 20%, or false
sales above 40%, the default rule changes before submission, and the README says
so.

## Records

Raw results go to `data/shadow-log/<date>-<variant>/`, like every result in this
repository: `trials.csv`, `samples.jsonl`, `summary.json`, `summary.md`.

`trials.csv` holds on-chain facts only: pool, mint, slots, class balances,
vault reserves, LP supply, the time of each event, and a flag "wallet chosen from
CoinGecko top holders". CoinGecko responses are never stored; at most their hash
(`docs/coingecko.md`). A run that went badly is published all the same.
