#!/usr/bin/env bash
# cargo, as cargo-mutants runs it:
#   CARGO=$PWD/programs/tellslip/mutants-cargo.sh cargo-mutants mutants
# (the binary itself: `cargo mutants` would reset CARGO to cargo's path).
# The tests load target/deploy/tellslip.so, so before each test build the SBF
# binary is rebuilt from the mutated source; a mutant that does not build for
# SBF fails here. Run inside the anchor container: see docs/program.md.
set -euo pipefail
REAL_CARGO=${REAL_CARGO:-/root/.cargo/bin/cargo}
if [ "${1:-}" = test ]; then
  env -u CARGO NO_DNA=1 cargo-build-sbf --manifest-path programs/tellslip/Cargo.toml --sbf-out-dir target/deploy >&2
fi
exec "$REAL_CARGO" "$@"
