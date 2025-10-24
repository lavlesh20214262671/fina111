#!/usr/bin/env bash
# start_sims.sh
# Usage: ./start_sims.sh [--force-kill]
# Starts simulated_node.py A and B via nohup, writes logs to ~/ollama/final/sim_A.log and sim_B.log
# Optionally --force-kill will kill any process listening on the ports first.

set -eu

ROOT_DIR="${ROOT_DIR:-$(cd "$(dirname "$0")" && pwd)}"
WATCHER_DIR="$ROOT_DIR/watcher"
SIM_A_PORT="${A_PORT:-5000}"
SIM_B_PORT="${B_PORT:-5001}"
SIM_PY="simulated_node.py"
SIM_A_LOG="$ROOT_DIR/sim_A.log"
SIM_B_LOG="$ROOT_DIR/sim_B.log"

FORCE_KILL=0
if [ "${1:-}" = "--force-kill" ]; then
  FORCE_KILL=1
fi

echo "Starting simulators (root=${ROOT_DIR})"
cd "$WATCHER_DIR"

# optionally kill existing processes holding the ports
if [ "$FORCE_KILL" -eq 1 ]; then
  echo "Force-kill: killing processes on ports ${SIM_A_PORT} and ${SIM_B_PORT} (if any)..."
  if command -v fuser >/dev/null 2>&1; then
    sudo fuser -k ${SIM_A_PORT}/tcp || true
    sudo fuser -k ${SIM_B_PORT}/tcp || true
  else
    echo "fuser not available; skipping force-kill"
  fi
fi

# start simulators with nohup; append logs
echo "Launching A (port ${SIM_A_PORT}) -> ${SIM_A_LOG}"
nohup python "$SIM_PY" --port "${SIM_A_PORT}" --role A > "${SIM_A_LOG}" 2>&1 &

sleep 1

echo "Launching B (port ${SIM_B_PORT}) -> ${SIM_B_LOG}"
nohup python "$SIM_PY" --port "${SIM_B_PORT}" --role B > "${SIM_B_LOG}" 2>&1 &

sleep 2

echo "Status (listening ports):"
if command -v ss >/dev/null 2>&1; then
  ss -ltnp | egrep ":${SIM_A_PORT}|:${SIM_B_PORT}" || true
else
  sudo lsof -i :"${SIM_A_PORT}" -P -n || true
  sudo lsof -i :"${SIM_B_PORT}" -P -n || true
fi

echo ""
echo "Tailing last 10 lines of logs:"
echo "---- ${SIM_A_LOG} ----"
tail -n 10 "${SIM_A_LOG}" || true
echo "---- ${SIM_B_LOG} ----"
tail -n 10 "${SIM_B_LOG}" || true

echo ""
echo "Done. To stop, run: pkill -f \"$SIM_PY\"  (or use sim_registry stop if backend started them)"
