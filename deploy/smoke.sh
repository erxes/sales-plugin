#!/bin/sh
# Smoke test against a running deploy/docker-compose.yml stack: core sets up an
# owner, lists sales as installed, issues a plugin session, and the sales API
# answers it from Postgres as the plugin's role.
#   deploy/smoke.sh http://localhost:8080 http://localhost:3399
set -eu
command -v jq >/dev/null || { echo 'needs jq' >&2; exit 1; }
CORE="${1:-http://localhost:8080}"
SALES="${2:-http://localhost:3399}"
JAR="$(mktemp)"
trap 'rm -f "$JAR"' EXIT
H='sec-fetch-site: same-origin'

step() { printf '\n== %s\n' "$*"; }
fail() { echo "FAIL: $*" >&2; exit 1; }
wait_for() {
  i=0
  until curl -fsS "$1" >/dev/null 2>&1; do
    i=$((i + 1)); [ "$i" -gt 60 ] && fail "$1 not answering after 120s"
    sleep 2
  done
}
rpc() {
  curl -fsS -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
    "$SALES/api/rpc/$1" -d "{\"json\":$2}"
}

step "waiting for core and sales"
wait_for "$CORE/core/v1/setup"
wait_for "$SALES/health"

step "first-run setup signs in"
# The owner e2e/owner.ts names: CI runs the browser flows on this database next.
curl -fsS -c "$JAR" -H "$H" -H 'content-type: application/json' "$CORE/core/v1/setup" \
  -d '{"organizationName":"E2E Sales","country":"MN","firstName":"Olivia","lastName":"Owner","email":"owner@e2e.test","password":"E2e-owner-pass-1"}' >/dev/null || fail "setup"

step "core lists sales as installed"
i=0
until curl -fsS -b "$JAR" "$CORE/core/v1/plugins" | jq -e '.data[] | select(.name == "sales" and .installation.status == "active")' >/dev/null; do
  i=$((i + 1)); [ "$i" -gt 60 ] && fail "sales is not installed after 120s"
  sleep 2
done

step "a plugin session reaches the sales API"
TOKEN="$(curl -fsS -b "$JAR" -H "$H" -H 'content-type: application/json' "$CORE/core/v1/plugins/sales/session" -d '{}' | jq -r .token)"
[ -n "$TOKEN" ] && [ "$TOKEN" != null ] || fail "plugin session"

step "a board with its default pipeline and stages round-trips"
board="$(rpc boards/create '{"name":"Smoke board"}' | jq -r .json.id)"
[ -n "$board" ] && [ "$board" != null ] || fail "create board"
rpc boards/list '{}' | jq -e --arg id "$board" '.json[] | select(.id == $id)' >/dev/null || fail "list boards"

step "the API refuses a request without a session"
code="$(curl -s -o /dev/null -w '%{http_code}' -H 'content-type: application/json' "$SALES/api/rpc/boards/list" -d '{"json":{}}')"
[ "$code" = 401 ] || fail "no session returned $code"

printf '\nsmoke test passed\n'
