#!/bin/sh
# Creates Grafana accounts that mirror the Innovera NOC roles:
#   System Administrator        -> Grafana Admin
#   Network Operations Engineer -> Grafana Editor
#   Management Viewer           -> Grafana Viewer
# Safe to run more than once. Runs automatically as the grafana-users service.
#
# Manual use: GRAFANA_URL=http://localhost:3001/grafana sh setup-users.sh
set -eu

GRAFANA_URL="${GRAFANA_URL:-http://localhost:3001/grafana}"
ADMIN="admin:${GRAFANA_ADMIN_PASSWORD:-innovera-demo}"
PASSWORD="${TEAM_PASSWORD:-innovera-demo}"

echo "Waiting for Grafana at $GRAFANA_URL"
i=0
until curl -fsS "$GRAFANA_URL/api/health" >/dev/null 2>&1; do
  i=$((i + 1))
  [ "$i" -gt 60 ] && { echo "Grafana did not start"; exit 1; }
  sleep 2
done

create_user() { # name email role
  id=$(curl -fsS -u "$ADMIN" "$GRAFANA_URL/api/users/lookup?loginOrEmail=$2" 2>/dev/null | sed -n 's/^{"id":\([0-9]*\).*/\1/p')
  if [ -z "$id" ]; then
    id=$(curl -fsS -u "$ADMIN" -H "Content-Type: application/json" -X POST "$GRAFANA_URL/api/admin/users" \
      -d "{\"name\":\"$1\",\"email\":\"$2\",\"login\":\"$2\",\"password\":\"$PASSWORD\"}" | sed -n 's/.*"id":\([0-9]*\).*/\1/p')
    echo "Created $2"
  fi
  curl -fsS -u "$ADMIN" -H "Content-Type: application/json" -X PATCH "$GRAFANA_URL/api/org/users/$id" \
    -d "{\"role\":\"$3\"}" >/dev/null
  echo "$2 -> $3"
}

create_user "NOC Admin" "admin@innovera.online" "Admin"
create_user "Ops Engineer 01" "perera@innovera.online" "Editor"
create_user "Operations Lead" "lead@innovera.online" "Viewer"
