#!/usr/bin/env bash
# Local validator with the Tellslip program (upgrade authority: the key in
# .keys/devnet-deployer.json) and Raydium CPMM as deployed on devnet, with the
# two accounts its pools need. Used by the keeper's end-to-end run.
set -euo pipefail
cd /workdir
F=programs/tellslip/tests/fixtures
OUT=/tmp/accounts
mkdir -p "$OUT"

# account <address> <owner> <file> <lamports>
account() {
  local size; size=$(stat -c %s "$3")
  printf '{"pubkey":"%s","account":{"lamports":%s,"data":["%s","base64"],"owner":"%s","executable":false,"rentEpoch":0,"space":%s}}' \
    "$1" "$4" "$(base64 -w0 "$3")" "$2" "$size" > "$OUT/$1.json"
}
rent() { echo $(( ($(stat -c %s "$1") + 128) * 6960 )); }

CPMM=DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb
TOKEN=TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA
account 5MxLgy9oPdTC3YgkiePHqr3EoCRD9uLVYRQS2ANAs7wy $CPMM $F/raydium_amm_config_0.bin "$(rent $F/raydium_amm_config_0.bin)"
# The create-pool fee account is native wSOL: its lamports back its balance.
FEE_AMOUNT=$(od -An -t u8 -j 64 -N 8 $F/raydium_create_pool_fee.bin | tr -d ' ')
account 3oE58BKVt8KuYkGxx8zBojugnymWmBiyafWgMrnb6eYy $TOKEN $F/raydium_create_pool_fee.bin $(( $(rent $F/raydium_create_pool_fee.bin) + FEE_AMOUNT ))

AUTHORITY=$(solana-keygen pubkey .keys/devnet-deployer.json)
exec solana-test-validator \
  --reset \
  --ledger /ledger \
  --bind-address "$(hostname -i | cut -d' ' -f1)" \
  --rpc-port 8899 \
  --upgradeable-program 3Cc1c7rzLGhRik52cBMkMgN6BWjBjMJsvrgszLRfBk2x target/deploy/tellslip.so "$AUTHORITY" \
  --bpf-program $CPMM $F/raydium_cpmm_devnet.so \
  --account-dir "$OUT" \
  --log
