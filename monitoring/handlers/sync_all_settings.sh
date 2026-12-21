#!/usr/bin/env bash

set -Eeuo pipefail

SETTINGS="${1:?Settings JSON required}"
shift

NAGIOS="/usr/local/nagios/bin/nagios"
MAIN_CFG="/usr/local/nagios/etc/nagios.cfg"
UPDATER="/opt/noc-monitoring/handlers/apply_monitoring_settings.py"
GENERATOR="/opt/noc-monitoring/handlers/generate_managed_config.py"
MANAGED="/usr/local/nagios/etc/objects/noc-portal-managed.cfg"

if [[ $EUID -ne 0 || $# -eq 0 ]]; then
    echo "Root access and configuration targets required"
    exit 1
fi

umask 077

exec 9>/run/lock/noc-config-sync.lock
flock -n 9 || exit 1

BACKUP=$(mktemp -d /var/backups/noc-monitoring/batch-XXXXXXXX)

declare -a FILES=()
declare -a EXTERNAL_FILES=()

# Back up existing external configurations.

for target in "$@"; do

    CFG=$(realpath "$target")

    case "$CFG" in
        /usr/local/nagios/etc/objects/*.cfg) ;;
        *) exit 1 ;;
    esac

    [[ -f "$CFG" && "$CFG" != "$MANAGED" ]] || exit 1

    EXTERNAL_FILES+=("$CFG")
    FILES+=("$CFG")

    cp -a "$CFG" "$BACKUP/${#FILES[@]}.cfg"

done

# Back up the portal-managed configuration.

[[ -f "$MANAGED" && ! -L "$MANAGED" ]] || exit 1

FILES+=("$MANAGED")

cp -a "$MANAGED" "$BACKUP/${#FILES[@]}.cfg"

printf '%s\n' "${FILES[@]}" > "$BACKUP/manifest.txt"

# Generate new configuration before modifying Nagios files.

python3 "$GENERATOR" "$SETTINGS" \
    --collector-id nocserver \
    > "$BACKUP/generated-next.cfg"

# Prepare external-only settings.

python3 - "$SETTINGS" "$BACKUP/external-settings.json" <<'PY'
import json
import sys
from pathlib import Path

data = json.loads(Path(sys.argv[1]).read_text())

data["devices"] = [
    d for d in data["devices"]
    if d["config_source"] == "EXTERNAL"
]

data["services"] = [
    s for s in data["services"]
    if s["config_source"] == "EXTERNAL"
    and s["host_config_source"] == "EXTERNAL"
]

Path(sys.argv[2]).write_text(json.dumps(data))
PY

# Restore all files if any update fails.

rollback() {

    trap - ERR
    set +e

    echo "UPDATE FAILED - Restoring all configurations"

    RESTORED=1

    for i in "${!FILES[@]}"; do

        cp -a "$BACKUP/$((i+1)).cfg" "${FILES[$i]}" ||
            RESTORED=0

    done

    if [[ "$RESTORED" -eq 1 ]]; then

        "$NAGIOS" -v "$MAIN_CFG" &&
            systemctl reload nagios

    else
        echo "RESTORE FAILED - Manual inspection required"
    fi

    exit 1
}

trap rollback ERR

# Update external monitoring settings.

for CFG in "${EXTERNAL_FILES[@]}"; do

    python3 "$UPDATER" \
        "$BACKUP/external-settings.json" \
        "$CFG" --apply --allow-no-match

done

# Install generated configuration atomically.

TMP=$(mktemp /usr/local/nagios/etc/objects/.noc-managed.XXXXXXXX)

trap 'rm -f -- "$TMP"' EXIT

install -o root -g nagios -m 0640 \
    "$BACKUP/generated-next.cfg" "$TMP"

mv -fT "$TMP" "$MANAGED"

# Validate and reload once.

"$NAGIOS" -v "$MAIN_CFG"

systemctl reload nagios
systemctl is-active --quiet nagios

trap - ERR

echo "MANAGED CONFIGURATION SYNCHRONIZATION PASSED"
echo "Backup: $BACKUP"
