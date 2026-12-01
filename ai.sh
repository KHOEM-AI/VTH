#!/usr/bin/env bash
# VTH: thin wrapper. The real launcher lives in KSV (single source of truth).
# It starts the VTH vault UI on :5177 (start_vth, /VTH/) together with the other services.
# Usage: ./ai.sh [run|stop|restart|status|check]
set -u
LAUNCHER="${KSV_LAUNCHER:-$HOME/KSV/ai.sh}"
if [ ! -f "$LAUNCHER" ]; then
  echo "Launcher not found: $LAUNCHER (set KSV_LAUNCHER to override)" >&2
  exit 1
fi
exec bash "$LAUNCHER" "$@"
