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
| `Config` | Keeper keys and beta limits per quote mint: minimum pool size, limit per guard, global limit. The allowed pool programs and quote mints (wSOL, USDC) are set once and cannot change. Only the program's upgrade authority can create it |
| `Watch` | Per pool: where its reserves are, and a ring of 32 reserve checkpoints the sale floor is averaged from |
| `Guard` | Per owner and mint: armed amount, the owner's token and quote accounts, up to 12 watched token accounts with their class and baseline, LP baseline, expiry, trip state |

There is no fee in the program.

## The trigger

Watched wallets are in two classes, each with its own sum.

| Class | Who | Trips when |
|---|---|---|
| Insider cluster | The creator, wallets that received the token from the creator, buyers in the pool's first slot (+1) | The class balance falls 25% below its baseline |
| Early buyers | Large early holders at a low average cost | At least 2 of them sell 90% or more, or the class balance falls 50% |

- These thresholds and the floor are constants in the program
  (`programs/tellslip/src/constants.rs`), not settings anyone can change.
- A closed token account counts as zero, so transfers out count as well.
- The condition has to hold for `hold_slots` (50 in the beta) before the guard
  trips, and still hold at the sale, so a brief transfer cannot set guards off.
  If it stops holding, the next `trip` call puts the guard back to armed.
- Raydium pools also trip when circulating LP falls 20% below the baseline
  taken when the guard was armed.
- Baselines change only with the owner's signature (arm, extend).

## The price floor

Anyone can call `observe` to write a checkpoint of the pool's reserves, at most
one per slot. After a trip the program averages the checkpoints taken since the
trip, at least 3 of them. For a sale of `a` tokens into averaged reserves `x'`
(token) and `y'` (quote), fair output is `y' * a / (x' + a)`, and the minimum
accepted is 94% of it. CoinGecko and oracles play no part in the price.

The program then checks the result itself: the owner's token account fell by
no more than the armed amount and the owner's quote account rose by at least
the floor, whatever the pool program did.

## Arming is refused when

- the pool's program is not on the allow list, swaps are disabled, or the
  quote reserve is below the minimum;
- less than 95% of the LP is burned (locked LP is not counted yet);
- the mint has a freeze authority, or a Token-2022 extension other than
  metadata and group pointers (a transfer hook, a permanent delegate, a transfer
  fee or a pause can block or skim a sale);
- the owner's own wallet is in the watch list (the app also leaves out wallets
  the creator funded before it builds the list);
- the amount is over the limit per guard, over the owner's share of the pool's
  token reserve (1%), or over the global limit.

## Instructions

| Instruction | Who signs | Does |
|---|---|---|
| `init_config`, `update_config` | upgrade authority, then admin | Creates the config; changes keepers, limits and the pause |
| `init_watch` | anyone | Starts watching a pool on the allow list |
| `observe` | anyone | Writes a reserve checkpoint to `Watch` |
| `arm` | owner | Approves the exact amount to the guard, records watched accounts and baselines |
| `trip` | anyone | Starts the hold, trips the guard once it held, clears it when the condition stops |
| `sell` | keeper for 75 slots after the trip, then anyone | Swaps the armed amount in the pool with the floor as minimum, proceeds to the owner's associated token account, then closes the guard and returns its rent to the owner |
| `close_guard`, `revoke_all` | owner | Close guards and revoke their approvals |
| `expire` | anyone, after 30 days | Closes the guard and returns its rent. The approval stays in the wallet with nothing able to use it, until the owner revokes it |
| `extend` | owner | A new 30 days with a refreshed watch list, while not tripped |

The pause stops new guards only. Selling, closing and revoking always work.

## Release order

Tests of the invariants (LiteSVM, fuzzing), `solana-verify build`, deploy,
remote verification, `security.txt`, the verification PDA, and only then the
upgrade authority is revoked. A new version is a new program ID: guards are
armed again with one tap.
