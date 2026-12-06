# The program

What the Tellslip program (`programs/tellslip`) allows, and what it refuses.
The three promises below are the product; everything else serves them.

1. **Only what you armed.** A guard approves the exact token amount you chose,
   for 30 days. The program can move no more and nothing else.
2. **Only after the wallets you watch start dumping.** A sale before the trigger
   fails with `NotTripped`.
3. **Only to you.** Proceeds go to your own token account in the same
   transaction, at no less than the floor price.

The keeper only sends transactions. It never holds tokens, and if it is gone,
anyone can send the sale after its window; the program still enforces all three.

## Accounts

| Account | Holds |
|---|---|
| `Config` | Allowed pools (PumpSwap, Raydium CPMM), quote mints (wSOL, USDC), minimum pool size (50 SOL or 10,000 USDC), keeper keys, beta limits, `fee_bps` (0 in the beta) |
| `Watch` | Per pool: a ring of reserve checkpoints for the average price after a trip |
| `Guard` | Per owner and mint: armed amount, watched token accounts with their class and baseline balance, LP baseline, expiry |

## The trigger

Watched wallets are in two classes, each with its own sum.

| Class | Who | Trips when |
|---|---|---|
| Insider cluster | The creator, wallets that received the token from the creator, buyers in the pool's first slot (+1) | The class balance falls 25% below its baseline |
| Early buyers | Large early holders at a low average cost | At least 2 of them sell 90% or more, or the class balance falls 50% |

- A closed token account counts as zero, so transfers out count as well.
- The condition has to hold for a number of slots before the price window opens,
  and still hold at the sale, so a brief transfer cannot set guards off.
- Raydium pools also trip when the LP supply falls 20% below the baseline taken
  when the guard was armed. PumpSwap burns LP at migration.
- Baselines change only with the owner's signature (arm, extend).

## The price floor

After a trip the program averages the pool's price over a window of slots from
its own checkpoints. For a sale of `a` tokens into reserves `x'` (token) and
`y'` (quote), fair output is `y' * a / (x' + a)`, and the minimum accepted is
94% of it. CoinGecko and oracles play no part in the price.

## Arming is refused when

- the pool is not on the allow list, or smaller than the minimum;
- less than 95% of the LP is burned or locked;
- the mint has a transfer hook or a permanent delegate;
- the owner is one of the watched wallets, or was funded by the creator;
- the amount is over the beta limit per guard, the owner's share of the pool's
  reserve, or the global limit.

## Instructions

| Instruction | Who signs | Does |
|---|---|---|
| `arm` | owner | Approves the exact amount to the guard's delegate, records watched accounts and baselines |
| `observe` | anyone | Writes a reserve checkpoint to `Watch` |
| `trip` | anyone | Marks the guard tripped once the condition holds |
| `sell` | keeper first, then anyone | Swaps the armed amount in the pool, floor as minimum, proceeds to the owner |
| `close_guard`, `revoke_all` | owner | Closes guards and revokes their approvals |
| `expire` | anyone, after 30 days | Closes the guard and revokes the approval |
| `extend` | owner | A new 30 days with a refreshed watch list |
| `rotate_keepers` | owner | Accepts the current keeper keys for the owner's guards |

## Release order

Tests of the invariants (LiteSVM, fuzzing), `solana-verify build`, deploy,
remote verification, `security.txt`, the verification PDA, and only then the
upgrade authority is revoked. A new version is a new program ID: guards are
armed again with one tap.
