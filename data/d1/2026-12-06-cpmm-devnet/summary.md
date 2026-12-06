# D1: Raydium CPMM on devnet

Date: 2026-12-06. Cluster: devnet, read-only (program and accounts dumped, no
transactions sent).

| Question | Answer |
|---|---|
| Is CPMM deployed on devnet? | Yes, `DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb`, 1,766,640 bytes, sha256 `30a9273d…d8d1` |
| Can anyone create a pool there? | Yes. AMM configs 0, 1, 2 have `disable_create_pool = 0`; trade fees 0.25%, 0.30%, 0.50%; creation fee 0.15 SOL to `3oE58BKV…6eYy` |
| Do our `PoolState` offsets match the deployed program? | Yes. A pool created by CPMM's own `initialize` is read by `cpmm::Pool::read`: vaults, mints, LP mint, status and fee counters |
| Can the guard PDA sell as the SPL delegate? | Yes. CPMM's `swap_base_input` takes the guard as `payer` and moves the owner's tokens through the approval; no ATA-of-payer rule |
| Does the floor hold in a real swap? | Yes. Proceeds are at or above 94% of the averaged fair price with quote at token_0 and at token_1 |
| What happens if the price is pushed down right before the sale? | CPMM refuses with `ExceededSlippage`; the owner's tokens stay and the guard stays tripped |

Evidence: `programs/tellslip/tests/cpmm.rs` (5 tests), fixtures in
`programs/tellslip/tests/fixtures/`.

Open:

- With 95% or more of LP burned, the LP trigger (circulating LP −20%) cannot
  fire in a CPMM pool: burned LP cannot be withdrawn. It becomes useful once
  locked LP counts toward the 95%.
