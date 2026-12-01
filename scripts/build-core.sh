#!/usr/bin/env bash
# SPDX-License-Identifier: MPL-2.0
# Copyright (c) Jonathan D.A. Jewell <j.d.a.jewell@open.ac.uk>
#
# Compile every core module to a Bun ES module in build/core. Each module is
# compiled on its own, so each test imports only what it tests.
#
# AFFINESCRIPT names the compiler (default: build/affinescript, as built by
# scripts/build-affinescript.sh); AFFINESCRIPT_STDLIB its stdlib.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
compiler="${AFFINESCRIPT:-$root/build/affinescript/_build/default/bin/main.exe}"
stdlib_dir="${AFFINESCRIPT_STDLIB:-$(cd "$(dirname "$compiler")/../../.." && pwd)/stdlib}"
[ -x "$compiler" ] || { echo "no compiler at $compiler; run scripts/build-affinescript.sh" >&2; exit 1; }
[ -d "$stdlib_dir" ] || { echo "no stdlib at $stdlib_dir; set AFFINESCRIPT_STDLIB" >&2; exit 1; }
export AFFINESCRIPT_STDLIB="$stdlib_dir"

mkdir -p "$root/build/core"
cd "$root/src/core"
for src in *.affine; do
  out="$root/build/core/${src%.affine}.bun.js"
  "$compiler" compile "$src" -o "$out" --bun-esm >/dev/null
  # The emitted module must load under Bun before any test runs.
  bun --check "$out"
  echo "compiled $src"
done
