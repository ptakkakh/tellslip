#!/usr/bin/env bash
# Builds, tests and lints the program. Run inside the anchor container:
#   docker compose run --rm anchor programs/tellslip/test.sh
# Extra arguments go to `cargo test`, e.g. `--test pumpswap`.
#
# The tellslip crate is always rebuilt: the Docker VM clock can run ahead of
# the host's, and cargo then takes a file just edited on the host for older
# than its last build and skips it.
set -euo pipefail
cd "$(dirname "$0")/../.."
export NO_DNA=1
cargo clean -p tellslip >/dev/null 2>&1 || true
rm -rf target/sbpf*-solana-solana/release/.fingerprint/tellslip-* target/deploy/tellslip.so
anchor build
# The SDK generates its client from this copy; CI fails if it is stale.
cp target/idl/tellslip.json packages/sdk/idl/tellslip.json
cargo test -p tellslip "$@"
cargo clippy -p tellslip --all-targets -- -D warnings
