#!/bin/bash
# Xcode runs this before it compiles the module. After the first time it only takes a moment.
set -e
folder="$PODS_TARGET_SRCROOT/ios/build/$PLATFORM_NAME"
models="$PODS_TARGET_SRCROOT/../../../engine/models"
for name in segmentation text_finder text_reader; do
  if [[ ! -f "$models/$name.onnx" ]]; then
    echo "error: The recognition models are missing. See engine/README.md for where to get them."
    exit 1
  fi
done
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
if ! command -v cmake > /dev/null; then
  echo "error: CMake is missing. Install it with: brew install cmake"
  exit 1
fi
# Xcode's own settings would also reach the programs that CMake builds for this Mac.
run() { env -i HOME="$HOME" PATH="$PATH" TMPDIR="$TMPDIR" DEVELOPER_DIR="$DEVELOPER_DIR" "$@"; }
run cmake -S "$PODS_TARGET_SRCROOT/ios" -B "$folder" -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_SYSTEM_NAME=iOS -DCMAKE_SYSTEM_PROCESSOR=arm64 -DCMAKE_OSX_ARCHITECTURES=arm64 \
  -DCMAKE_OSX_SYSROOT="$PLATFORM_NAME" -DCMAKE_OSX_DEPLOYMENT_TARGET="$IPHONEOS_DEPLOYMENT_TARGET"
run cmake --build "$folder" --target quavy -j "$(sysctl -n hw.perflevel0.logicalcpu)"
