# Shadow log protocol

The shadow log answers one question before anyone trusts Tellslip with money:
on new Solana tokens, do the watched wallets move before the price does, and
does leaving on their move keep more than a plain stop-loss?

The rule below is registered before the data exists. Status: **draft**. It is
frozen by a commit on 7 December 2026; the commit hash is published on X the
same day. Any later change is a separate variant with its own hash, and both
are reported.

## Universe

- Every new pool on PumpSwap or Raydium CPMM with at least 20,000 USD in
  reserve, found through the CoinGecko pools megafilter (newest first), from the
  freeze until 15 December 2026, 20:00 UTC.
- For each pool, the default watch list a guard would get at that moment
  (`docs/program.md`, The trigger), with the source of each wallet.

## The rule

| Parameter | Value |
|---|---|
| Insider cluster | trips at a 25% fall of the class balance |
| Early buyers | trip when 2 or more sell at least 90%, or the class balance falls 50% |
| Hold | the condition holds for 50 slots before the window opens |
| Raydium LP | trips at a 20% fall of LP supply below the baseline |
| Price window | average over the slots after the trip, floor 94% of fair |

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
- Further fall of the price 1 hour and 24 hours after the exit.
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
