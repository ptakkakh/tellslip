# Test fixtures

Raydium CPMM as deployed on devnet, used by `tests/cpmm.rs` to run real
swaps in LiteSVM. Raydium's program is Apache-2.0
([raydium-io/raydium-cp-swap](https://github.com/raydium-io/raydium-cp-swap)).

| File | What | sha256 |
|---|---|---|
| `raydium_cpmm_devnet.so` | Program `DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb`, dumped 2026-12-06 | `30a9273dda17d7b3513889af1dab1185d9facc4756a6edf36c42f30ba228d8d1` |
| `raydium_amm_config_0.bin` | AMM config index 0 (`5MxLgy9oPdTC3YgkiePHqr3EoCRD9uLVYRQS2ANAs7wy`), 0.25% trade fee | `3b5ca2f3187261cc048e2353789242067c3aff19cab67168f86dbbd29d99f21c` |
| `raydium_create_pool_fee.bin` | The wSOL account pool creation pays into (`3oE58BKVt8KuYkGxx8zBojugnymWmBiyafWgMrnb6eYy`) | `47884db3568142d74d0cc2dd08e34f33c44ed29548a620c64fdb4e3829be85e6` |

`fetch.sh` refreshes them. A changed hash means Raydium upgraded the program:
run the tests before trusting the new files.
