#!/usr/bin/env bash

set -Eeuo pipefail

PROJECT_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
RUN_DIR="$PROJECT_ROOT/.run"
PID_FILE="$RUN_DIR/glados-checkin.pid"
ENV_FILE="${ENV_FILE:-$PROJECT_ROOT/.env}"
STOP_TIMEOUT_SECONDS="${STOP_TIMEOUT_SECONDS:-30}"
WEB_PORT="${WEB_PORT:-3001}"
RUN_MIGRATIONS=0

cd "$PROJECT_ROOT"

if [[ -f "$ENV_FILE" ]]; then
  ENV_FILE="$(cd -- "$(dirname -- "$ENV_FILE")" && pwd)/$(basename -- "$ENV_FILE")"
  export DOTENV_CONFIG_PATH="$ENV_FILE"
  echo "[start] Loading environment file: $ENV_FILE"
else
  echo "[start] Warning: environment file not found: $ENV_FILE" >&2
  echo "[start] Node services will use process environment and built-in defaults (including Redis 127.0.0.1:6379)." >&2
fi

usage() {
  cat <<'EOF'
Usage: ./scripts/start.sh [options]

Restarts API, Web, Worker, and Scheduler as one foreground process group.
If an earlier instance from this project is running, it is stopped first.

Options:
  --migrate   Run database migrations before starting services.
  -h, --help  Show this help message.

Environment:
  ENV_FILE              Environment file (default: <project>/.env).
  WEB_PORT             Web listening port (default: 3001).
  PORT                 API listening port (default: 3000, read by the API config).
  STOP_TIMEOUT_SECONDS Seconds to wait before force-stopping old processes (default: 30).
EOF
}

while (($# > 0)); do
  case "$1" in
    --migrate)
      RUN_MIGRATIONS=1
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "[start] Unknown option: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
  shift
done

if [[ ! "$STOP_TIMEOUT_SECONDS" =~ ^[1-9][0-9]*$ ]]; then
  echo "[start] STOP_TIMEOUT_SECONDS must be a positive integer." >&2
  exit 2
fi

for command_name in bun node; do
  if ! command -v "$command_name" >/dev/null 2>&1; then
    echo "[start] Required command not found: $command_name" >&2
    exit 1
  fi
done

required_paths=(
  "dist/src/server.js"
  "dist/src/worker.js"
  "dist/src/scheduler.js"
  "web/.next/BUILD_ID"
  "node_modules/next/dist/bin/next"
)

for required_path in "${required_paths[@]}"; do
  if [[ ! -e "$required_path" ]]; then
    echo "[start] Missing build output: $required_path" >&2
    echo "[start] Run ./scripts/build.sh first." >&2
    exit 1
  fi
done

wait_for_process_to_stop() {
  local process_pid="$1"
  local elapsed=0

  while kill -0 "$process_pid" 2>/dev/null; do
    if ((elapsed >= STOP_TIMEOUT_SECONDS)); then
      return 1
    fi
    sleep 1
    ((elapsed += 1))
  done
}

stop_processes() {
  local reason="$1"
  shift
  local process_pids=("$@")

  if ((${#process_pids[@]} == 0)); then
    return
  fi

  echo "[start] Stopping $reason: ${process_pids[*]}"
  kill -TERM "${process_pids[@]}" 2>/dev/null || true

  for process_pid in "${process_pids[@]}"; do
    if ! wait_for_process_to_stop "$process_pid"; then
      echo "[start] Process $process_pid did not stop in ${STOP_TIMEOUT_SECONDS}s; forcing shutdown." >&2
      kill -KILL "$process_pid" 2>/dev/null || true
      wait_for_process_to_stop "$process_pid" || true
    fi
  done
}

stop_previous_supervisor() {
  if [[ ! -f "$PID_FILE" ]]; then
    return
  fi

  local previous_pid=""
  IFS= read -r previous_pid < "$PID_FILE" || true
  if [[ ! "$previous_pid" =~ ^[0-9]+$ ]]; then
    rm -f "$PID_FILE"
    return
  fi

  if ! kill -0 "$previous_pid" 2>/dev/null; then
    rm -f "$PID_FILE"
    return
  fi

  local previous_command
  previous_command="$(ps -p "$previous_pid" -o command= 2>/dev/null || true)"
  if [[ "$previous_command" != *"scripts/start.sh"* ]]; then
    echo "[start] Ignoring stale PID file; pid $previous_pid belongs to another command." >&2
    rm -f "$PID_FILE"
    return
  fi

  stop_processes "previous unified instance" "$previous_pid"
  rm -f "$PID_FILE"
}

find_legacy_project_processes() {
  local process_path process_pid process_cwd process_command

  [[ -d /proc ]] || return
  for process_path in /proc/[0-9]*; do
    process_pid="${process_path##*/}"
    [[ "$process_pid" != "$$" ]] || continue
    process_cwd="$(readlink "$process_path/cwd" 2>/dev/null || true)"
    [[ "$process_cwd" == "$PROJECT_ROOT" ]] || continue
    process_command="$(tr '\0' ' ' < "$process_path/cmdline" 2>/dev/null || true)"

    case "$process_command" in
      *"dist/src/server.js"*|*"dist/src/worker.js"*|*"dist/src/scheduler.js"*|*"node_modules/next/dist/bin/next start web"*)
        printf '%s\n' "$process_pid"
        ;;
    esac
  done
}

stop_legacy_project_processes() {
  local legacy_output
  local legacy_pids=()
  legacy_output="$(find_legacy_project_processes)"
  if [[ -n "$legacy_output" ]]; then
    while IFS= read -r legacy_pid; do
      [[ -n "$legacy_pid" ]] && legacy_pids+=("$legacy_pid")
    done <<< "$legacy_output"
  fi
  stop_processes "legacy project services" "${legacy_pids[@]}"
}

declare -a SERVICE_NAMES=()
declare -a SERVICE_PIDS=()

remove_own_pid_file() {
  local recorded_pid=""
  if [[ -f "$PID_FILE" ]]; then
    IFS= read -r recorded_pid < "$PID_FILE" || true
    if [[ "$recorded_pid" == "$$" ]]; then
      rm -f "$PID_FILE"
    fi
  fi
}

shutdown_services() {
  trap - EXIT INT TERM
  if ((${#SERVICE_PIDS[@]} > 0)); then
    echo "[start] Stopping services..."
    kill -TERM "${SERVICE_PIDS[@]}" 2>/dev/null || true
    for service_pid in "${SERVICE_PIDS[@]}"; do
      wait "$service_pid" 2>/dev/null || true
    done
    echo "[start] All services stopped."
  fi
  remove_own_pid_file
}

start_service() {
  local service_name="$1"
  shift

  echo "[start] Starting $service_name..."
  "$@" &
  local service_pid=$!
  SERVICE_NAMES+=("$service_name")
  SERVICE_PIDS+=("$service_pid")
  echo "[start] $service_name started (pid=$service_pid)."
}

mkdir -p "$RUN_DIR"
stop_previous_supervisor
stop_legacy_project_processes

umask 077
printf '%s\n' "$$" > "$PID_FILE"

trap shutdown_services EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

if ((RUN_MIGRATIONS == 1)); then
  echo "[start] Running database migrations..."
  bun run migrate
fi

export NODE_ENV=production

start_service "API" node dist/src/server.js
start_service "Worker" node dist/src/worker.js
start_service "Scheduler" node dist/src/scheduler.js
start_service "Web" node node_modules/next/dist/bin/next start web -p "$WEB_PORT"

echo "[start] All services are running. API port=${PORT:-3000}, Web port=$WEB_PORT."

while true; do
  for index in "${!SERVICE_PIDS[@]}"; do
    service_pid="${SERVICE_PIDS[$index]}"
    if ! kill -0 "$service_pid" 2>/dev/null; then
      set +e
      wait "$service_pid"
      service_status=$?
      set -e
      echo "[start] ${SERVICE_NAMES[$index]} exited unexpectedly (status=$service_status)." >&2
      if ((service_status == 0)); then
        exit 1
      fi
      exit "$service_status"
    fi
  done
  sleep 1
done
