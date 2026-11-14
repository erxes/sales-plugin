#!/usr/bin/env bash
# Packs core's shared packages from a checkout of erxes (branch postgre) into .packs/,
# which pnpm-workspace.yaml's overrides and ui/package.json install from.
set -euo pipefail
core="${1:?usage: pnpm core:packs <path to the erxes checkout>}"
packs="$(pwd)/.packs"
filters=(--filter @erxes/ui --filter @erxes/core-contract --filter @erxes/plugin-sdk)
(cd "$core" && pnpm "${filters[@]}" build && rm -rf "$packs" && pnpm "${filters[@]}" exec pnpm pack --pack-destination "$packs")
pnpm install --no-frozen-lockfile
