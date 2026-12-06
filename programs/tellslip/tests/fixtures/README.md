# Test fixtures

The pool programs as deployed on devnet, used by `tests/cpmm.rs` and
`tests/pumpswap.rs` to run real swaps in LiteSVM. Raydium's program is
Apache-2.0 ([raydium-io/raydium-cp-swap](https://github.com/raydium-io/raydium-cp-swap));
the PumpSwap binaries are dumped from devnet for these tests only.

| File | What | sha256 |
|---|---|---|
| `raydium_cpmm_devnet.so` | Program `DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb`, dumped 2026-12-06 | `30a9273dda17d7b3513889af1dab1185d9facc4756a6edf36c42f30ba228d8d1` |
| `raydium_amm_config_0.bin` | AMM config index 0 (`5MxLgy9oPdTC3YgkiePHqr3EoCRD9uLVYRQS2ANAs7wy`), 0.25% trade fee | `3b5ca2f3187261cc048e2353789242067c3aff19cab67168f86dbbd29d99f21c` |
| `raydium_create_pool_fee.bin` | The wSOL account pool creation pays into (`3oE58BKVt8KuYkGxx8zBojugnymWmBiyafWgMrnb6eYy`) | `47884db3568142d74d0cc2dd08e34f33c44ed29548a620c64fdb4e3829be85e6` |

| `pump_amm_devnet.so` | PumpSwap `pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA`, dumped 2026-12-06 | `494d2257ed4a9a2bc3eb210b22cdb5058d77e17f1ba5095b636e96c86b1fd4ef` |
| `pump_fees_devnet.so` | Pump fee program `pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ`, which PumpSwap calls for its fees | `446db24678fa22700d8eda86c48ba361b325a084e319c0c66f780c953520b317` |
| `pump_global_config.bin` | PumpSwap global config (`ADyA8hdefvWN2dbGGWFotbzWxrAvLW83WG6QCVXvJKqw`): fees, fee and buyback recipients | `e0e8fb43dfe58674f6bf40b36978b636c2310cd5aec4f49e6b78e4e6b599de87` |
| `pump_fee_config.bin` | The fee program's config for PumpSwap | `384edb657a6f248b10db62d3e0ea3d84208e32ee90878d0fb09d8f29b05e6a75` |

`fetch.sh` refreshes them. A changed hash means Raydium upgraded the program:
run the tests before trusting the new files.
