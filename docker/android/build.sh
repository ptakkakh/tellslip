#!/usr/bin/env bash
# Builds apps/mobile into an APK.
#
#   build-android [debug|release]     (ABIS defaults to x86_64)
#
# The source is mounted read-only at /src. It is copied into /work, a volume
# with its own Linux node_modules and android/ folder, so the build never
# writes into the checkout and never mixes with a build made on the host.
# The APK lands in apps/mobile/dist/.
set -euo pipefail

variant="${1:-debug}"
abis="${ABIS:-x86_64}"
case "$variant" in
  debug) task=assembleDebug ;;
  release) task=assembleRelease ;;
  *) echo "usage: build-android [debug|release]" >&2; exit 2 ;;
esac

# The app imports @tellslip/sdk from ../../packages/sdk, so keep that layout.
mkdir -p /work/apps/mobile /work/packages/sdk
rsync -a --delete --exclude node_modules /src/packages/sdk/ /work/packages/sdk/
rsync -a --delete \
  --exclude node_modules --exclude android --exclude .expo --exclude dist --exclude .env \
  /src/apps/mobile/ /work/apps/mobile/
cd /work/apps/mobile

# Reinstall only when the lockfile changed.
if ! cmp -s package-lock.json node_modules/.tellslip-lock 2>/dev/null; then
  npm ci --no-audit --no-fund
  cp package-lock.json node_modules/.tellslip-lock
fi

npx expo prebuild -p android --no-install

cd android
./gradlew "$task" -PreactNativeArchitectures="$abis" --console=plain \
  --no-daemon -Dorg.gradle.workers.max="$(nproc)" \
  -Pkotlin.compiler.execution.strategy=in-process

mkdir -p /out
cp app/build/outputs/apk/"$variant"/*.apk /out/
ls -l /out
