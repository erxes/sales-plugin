#!/bin/sh
# Writes deploy/.env with random passwords and plugin secret (CI, or a first install).
set -eu
env="$(dirname "$0")/.env"
[ -f "$env" ] && { echo "$env exists, left as is"; exit 0; }
{
  echo "APP_URL=${APP_URL:-http://localhost:8080}"
  echo "DATA_OWNER_PASSWORD=$(openssl rand -hex 16)"
  echo "DATA_APP_PASSWORD=$(openssl rand -hex 16)"
  echo "SALES_DATA_PASSWORD=$(openssl rand -hex 16)"
  echo "SALES_PLUGIN_SECRET=$(openssl rand -hex 24)"
  echo "SALES_PUBLIC_URL=${SALES_PUBLIC_URL:-http://sales:${SALES_PORT:-3399}}"
} > "$env"
chmod 600 "$env"
echo "wrote $env"
