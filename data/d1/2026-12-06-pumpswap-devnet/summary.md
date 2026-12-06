# D1: PumpSwap on devnet

Date: 2026-12-06. Cluster: devnet, read-only (programs and accounts dumped, no
transactions sent). Sell accounts as built by `@pump-fun/pump-swap-sdk` 2.2.0.

| Question | Answer |
|---|---|
| Is PumpSwap deployed on devnet? | Yes, `pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA`, with its global config and the fee program `pfeeUxB6…ZVojVZ` |
| Can anyone create a pool there? | Yes, `create_pool` with any index; LP is a Token-2022 mint |
| Do our `Pool` offsets match the deployed program? | Yes: base mint 43, quote mint 75, LP mint 107, vaults 139 and 171, LP supply 203, coin creator 211, virtual quote reserves 245 (`i128`); pools are 287 bytes |
| Does a sell need the trader to own the token accounts? | No. The guard PDA signs as `user` and PumpSwap moves the owner's tokens through the approval and pays the owner's wSOL account |
| How many accounts does a sell take? | 21 named, then pool-v2 (coins with a coin creator), then a buyback fee recipient and its wSOL account; 2 more for cashback coins. The list has changed more than once (see the fee recipient notes in pump-public-docs), so the program takes it from the keeper and checks the outcome instead |
| Does the floor hold? | Yes. Proceeds are at or above 94% of the averaged fair price, priced on vault plus virtual quote reserves |
| A dump right before the sale? | PumpSwap refuses below the floor passed as its minimum; tokens stay and the guard stays tripped |

Evidence: `programs/tellslip/tests/pumpswap.rs` (4 tests).

Open:

- Graduated coins have a coin creator, so their sells add the pool-v2 account
  and pay a creator vault. The test pool has none; the keeper's devnet run
  with a graduated coin covers that path.
- Cashback coins need a `UserVolumeAccumulator` for the guard; the keeper
  creates it before the sale.
- Native wSOL: the owner's quote account must exist before arming (the app
  creates it), since the guard cannot pay rent.
