#!/usr/bin/env bash
# Starts the local validator for the keeper's localnet tests in CI: throwaway
# keys for the upgrade authority and the keeper (only when missing), the
# program from target/deploy/tellslip.so, then waits until it answers.
#   bash .github/scripts/localnet.sh
set -euo pipefail
IMAGE=quay.io/ottersec/anchor:v1.2.2
test -f target/deploy/tellslip.so || { echo "target/deploy/tellslip.so is missing: build the program first" >&2; exit 1; }
mkdir -p .keys
for k in devnet-deployer keeper; do
  if [ ! -f ".keys/$k.json" ]; then
    docker run --rm -v "$PWD/.keys:/keys" "$IMAGE" \
      bash -c "solana-keygen new --no-bip39-passphrase --silent --outfile /keys/$k.json >/dev/null && chmod 644 /keys/$k.json"
  fi
done
# The validator needs io_uring, which the default seccomp profile blocks on CI runners.
docker run -d --name tellslip-localnet --security-opt seccomp=unconfined -p 8899:8899 -p 8900:8900 -v "$PWD:/workdir" -w /workdir \
  --entrypoint bash "$IMAGE" docker/localnet/start.sh >/dev/null
for _ in $(seq 1 90); do
  if curl -sf -X POST -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"getHealth"}' http://localhost:8899 | grep -q '"ok"'; then
    echo "localnet is up"
    exit 0
  fi
  sleep 2
done
docker logs --tail 50 tellslip-localnet >&2
echo "localnet did not start" >&2
exit 1
