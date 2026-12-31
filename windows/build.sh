#!/bin/bash
# Local cross-build only. Supply the two SDK directories before compiling.
set -euo pipefail
cd "$(dirname "$0")"
BASE="$(cd .. && pwd)"
bin="${LLVM_MINGW:-$PWD/sdk/llvm}/bin"
wv="${WEBVIEW2_SDK:-$PWD/sdk/WebView2}/build/native"
if [[ ! -f "$wv/include/WebView2.h" || ! -x "$bin/x86_64-w64-mingw32-clang++" ]]; then
  echo "Set LLVM_MINGW and WEBVIEW2_SDK to the unpacked toolchain and SDK roots." >&2
  exit 1
fi
if [[ ! -f "$BASE/app/standalone/index.html" ]]; then
  echo "Run npm run standalone in app/ first." >&2
  exit 1
fi
mkdir -p build
export TMPDIR="$PWD/build"
clang++ -std=c++20 -Wall -Wextra -Werror test_policy.cpp -o build/policy-test
./build/policy-test
for arch in x64 arm64; do
  target=x86_64
  if [[ "$arch" == arm64 ]]; then target=aarch64; fi
  prefix="$bin/$target-w64-mingw32"
  out="$PWD/build/$arch"
  mkdir -p "$out/editor"
  "$prefix-windres" app.rc -O coff -o "$out/app.o"
  "$prefix-clang++" -std=c++20 -O2 -static -fdata-sections -ffunction-sections -mwindows -municode \
    -DUNICODE -D_UNICODE -D_WIN32_WINNT=0x0a00 -DWINVER=0x0a00 \
    -isystem "$wv/include" -Wall -Wextra -Werror \
    -Wl,--dynamicbase,--high-entropy-va,--nxcompat,--gc-sections,--no-insert-timestamp,-s \
    main.cpp "$out/app.o" -o "$out/PlaneToPart.exe" \
    -luser32 -lshell32 -lgdi32 -lole32 -luuid
  cp "$wv/$arch/WebView2Loader.dll" "$out/"
  cp "$BASE/app/standalone/index.html" "$BASE/THIRD-PARTY.txt" \
     "$BASE/docs/"{LICENSE_LGPL_21,OCCT-COPYRIGHT,OCCT_LGPL_EXCEPTION}.txt "$out/editor/"
  printf 'Local Windows %s files at %s\n' "$arch" "$out"
done
