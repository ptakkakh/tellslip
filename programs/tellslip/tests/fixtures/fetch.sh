#!/usr/bin/env bash
# Refreshes the Raydium CPMM fixtures from devnet (read-only RPC calls).
# Run inside the anchor container: docker compose run --rm anchor programs/tellslip/tests/fixtures/fetch.sh
set -euo pipefail
cd "$(dirname "$0")"
P=DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb
solana program dump -u devnet "$P" raydium_cpmm_devnet.so
# AMM config index 0 and the create-pool fee account the program pays into.
solana account -u devnet 5MxLgy9oPdTC3YgkiePHqr3EoCRD9uLVYRQS2ANAs7wy --output-file raydium_amm_config_0.bin
solana account -u devnet 3oE58BKVt8KuYkGxx8zBojugnymWmBiyafWgMrnb6eYy --output-file raydium_create_pool_fee.bin
A=pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA
F=pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ
solana program dump -u devnet "$A" pump_amm_devnet.so
solana program dump -u devnet "$F" pump_fees_devnet.so
solana account -u devnet ADyA8hdefvWN2dbGGWFotbzWxrAvLW83WG6QCVXvJKqw --output-file pump_global_config.bin
FC=$(solana find-program-derived-address "$F" string:fee_config "pubkey:$A" | cut -d" " -f1)
solana account -u devnet "$FC" --output-file pump_fee_config.bin
sha256sum raydium_* pump_*
