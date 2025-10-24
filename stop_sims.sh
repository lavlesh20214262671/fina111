#!/usr/bin/env bash
# stop_sims.sh
# Gracefully stops simulator A (port 5000) and B (port 5001)
# Works for both registry-started and manually started processes.

set -eu

ROOT_DIR="${ROOT_DIR:-$(cd "$(dirname "$0")" && pwd)}"
WATCHER_DIR="$ROOT_DIR/watcher"
SIM_PY="simulated_node.py"

SIM_A_PORT="${A_PORT:-5000}"
SIM_B_PORT="${B_PORT:-5001}"

echo "🛑 Stopping simulators (if running)..."
cd "$ROOT_DIR"

# Helper function to kill processes bound to a specific port
kill_port() {
  local port="$1"
  local name="$2"
  echo "Checking port ${port} for ${name}..."
  if command -v fuser >/dev/null 2>&1; then
    local pids
    pids=$(sudo fuser ${port}/tcp 2>/dev/null || true)
    if [ -n "${pids}" ]; then
      echo "Killing ${name} processes on port ${port}: ${pids}"
      sudo fuser -k ${port}/tcp || true
    else
      echo "No ${name} process found on port ${port}"
    fi
  elif command -v lsof >/dev/null 2>&1; then
    local pids
    pids=$(sudo lsof -t -i :${port} -sTCP:LISTEN || true)
    if [ -n "${pids}" ]; then
      echo "Killing ${name} (PID(s): ${pids})"
      for pid in ${pids}; do
        sudo kill -9 "${pid}" 2>/dev/null || true
      done
    else
      echo "No ${name} process found on port ${port}"
    fi
  else
    echo "⚠️ Neither fuser nor lsof available; skipping port ${port} kill"
  fi
}

# --- Attempt graceful stop via sim_registry (if backend is running) ---
echo "Attempting registry-based stop (if backend is active)..."
if curl -s http://127.0.0.1:8000/docs >/dev/null 2>&1; then
  echo "Backend API reachable, calling /api/api/sim/c to update state..."
  curl -s -X POST http://127.0.0.1:8000/api/api/sim/c >/dev/null 2>&1 || true
else
  echo "Backend not reachable, skipping registry stop (manual kill instead)"
fi

# --- Kill manual/leftover processes by port ---
kill_port "$SIM_A_PORT" "Sim-A"
kill_port "$SIM_B_PORT" "Sim-B"

# --- Verify ---
echo ""
echo "🔍 Verification after stop:"
if command -v ss >/dev/null 2>&1; then
  ss -ltnp | egrep ":${SIM_A_PORT}|:${SIM_B_PORT}" || echo "✅ No simulators listening."
else
  sudo lsof -i :"${SIM_A_PORT}" -P -n || true
  sudo lsof -i :"${SIM_B_PORT}" -P -n || true
fi

echo ""
echo "🧹 Cleanup complete."
