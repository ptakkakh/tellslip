#!/usr/bin/env bash
# Builds the program the way `solana-verify build` does, in the pinned
# solanafoundation/solana-verifiable-build image, and prints the executable
# hash. With a cluster, also hashes the program deployed there and compares.
#
#   docker compose run --rm verify                 build and hash
#   docker compose run --rm verify devnet          ... and compare with devnet
#
# The hash is SHA-256 over the .so with trailing zero bytes removed, which is
# what `solana-verify get-executable-hash` and `get-program-hash` print.
set -euo pipefail
cd /build
PROGRAM_ID=3Cc1c7rzLGhRik52cBMkMgN6BWjBjMJsvrgszLRfBk2x
SO=target/deploy/tellslip.so

# SBPF v3, as `anchor build` targets: devnet refuses the v0 that
# cargo build-sbf defaults to. `solana-verify` needs the same flag after `--`.
cargo build-sbf --arch v3 --manifest-path programs/tellslip/Cargo.toml -- --locked --frozen

hash() { python3 -c 'import hashlib,sys; d=open(sys.argv[1],"rb").read().rstrip(b"\0"); print(hashlib.sha256(d).hexdigest())' "$1"; }

built=$(hash "$SO")
echo "built:    $built  $SO"
[ $# -eq 0 ] && exit 0

case "$1" in
  devnet) url=https://api.devnet.solana.com ;;
  mainnet) url=https://api.mainnet-beta.solana.com ;;
  *) echo "usage: verify.sh [devnet|mainnet]" >&2; exit 2 ;;
esac
# The program's data account holds the executable after a 45-byte header.
python3 - "$url" "$PROGRAM_ID" /tmp/deployed.so <<'PY'
import base64, json, sys, urllib.request
url, program, out = sys.argv[1:]
def account(a):
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "getAccountInfo", "params": [a, {"encoding": "base64", "commitment": "confirmed"}]}).encode()
    req = urllib.request.Request(url, body, {"content-type": "application/json"})
    return base64.b64decode(json.load(urllib.request.urlopen(req))["result"]["value"]["data"][0])
alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
def b58(b):
    n = int.from_bytes(b, "big"); s = ""
    while n: n, r = divmod(n, 58); s = alphabet[r] + s
    return "1" * (len(b) - len(b.lstrip(bytes(1)))) + s
programdata = b58(account(program)[4:36])
open(out, "wb").write(account(programdata)[45:])
PY
deployed=$(hash /tmp/deployed.so)
echo "deployed: $deployed  $1 $PROGRAM_ID"
[ "$built" = "$deployed" ] && echo "match" || { echo "no match"; exit 1; }
