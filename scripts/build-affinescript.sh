#!/usr/bin/env bash
# SPDX-License-Identifier: MPL-2.0
# Copyright (c) Jonathan D.A. Jewell <j.d.a.jewell@open.ac.uk>
#
# Build the AffineScript compiler from the commit pinned in
# src/core/affinescript.pin, into build/affinescript. Nothing is downloaded as a
# binary: the compiler is built from source (owner ruling, 2026-11).
#
# Needs git, opam and an OCaml 4.14 switch. With --setup-ocaml (CI), it first
# runs the compiler repository's own tools/ci/setup-ocaml.sh, which makes a
# local switch inside build/affinescript.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
pin="$(tr -d '[:space:]' < "$root/src/core/affinescript.pin")"
dest="$root/build/affinescript"
repo="https://github.com/hyperpolymath/affinescript"

[[ "$pin" =~ ^[0-9a-f]{40}$ ]] || { echo "src/core/affinescript.pin must hold a full commit id" >&2; exit 1; }

if [ -x "$dest/_build/default/bin/main.exe" ] && [ "$(git -C "$dest" rev-parse HEAD 2>/dev/null)" = "$pin" ]; then
  echo "affinescript $pin already built"
  exit 0
fi

if [ ! -d "$dest/.git" ]; then
  mkdir -p "$dest"
  git -C "$dest" init -q
  git -C "$dest" remote add origin "$repo"
fi
git -C "$dest" fetch -q --depth 1 origin "$pin"
git -C "$dest" checkout -q --detach "$pin"
[ "$(git -C "$dest" rev-parse HEAD)" = "$pin" ] || { echo "checked out the wrong commit" >&2; exit 1; }

cd "$dest"
if [ "${1:-}" = "--setup-ocaml" ]; then
  bash tools/ci/setup-ocaml.sh
fi
opam install . --deps-only --yes
opam exec -- dune build bin/main.exe
echo "built affinescript $pin"
