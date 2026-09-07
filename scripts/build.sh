#!/usr/bin/env bash

set -Eeuo pipefail

PROJECT_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_ROOT"

INSTALL_DEPENDENCIES=1
RUN_MIGRATIONS=0
IGNORE_RESOURCE_CHECKS=0

# Defaults are intentionally conservative so the build can run on a 2-core,
# 2 GB Linux server without competing too aggressively with live services.
BUILD_NODE_HEAP_MB="${BUILD_NODE_HEAP_MB:-768}"
BUILD_MIN_AVAILABLE_MEMORY_MB="${BUILD_MIN_AVAILABLE_MEMORY_MB:-1024}"
BUILD_MIN_FREE_DISK_MB="${BUILD_MIN_FREE_DISK_MB:-1024}"
BUILD_NICE_LEVEL="${BUILD_NICE_LEVEL:-10}"
NEXT_BUILD_WORKERS="${NEXT_BUILD_WORKERS:-1}"
NEXT_STATIC_GENERATION_CONCURRENCY="${NEXT_STATIC_GENERATION_CONCURRENCY:-1}"

usage() {
  cat <<'EOF'
Usage: ./scripts/build.sh [options]

Options:
  --skip-install            Do not run bun install.
  --migrate                 Run database migrations after a successful build.
  --ignore-resource-checks  Build even when memory or disk checks fail.
  -h, --help                Show this help message.

Low-resource defaults (overridable with environment variables):
  BUILD_NODE_HEAP_MB=768
  BUILD_MIN_AVAILABLE_MEMORY_MB=1024
  BUILD_MIN_FREE_DISK_MB=1024
  BUILD_NICE_LEVEL=10
  NEXT_BUILD_WORKERS=1
  NEXT_STATIC_GENERATION_CONCURRENCY=1
EOF
}

require_positive_integer() {
  local variable_name="$1"
  local variable_value="$2"

  if [[ ! "$variable_value" =~ ^[1-9][0-9]*$ ]]; then
    echo "[build] $variable_name must be a positive integer, got: $variable_value" >&2
    exit 2
  fi
}

require_nice_level() {
  if [[ ! "$BUILD_NICE_LEVEL" =~ ^([0-9]|1[0-9])$ ]]; then
    echo "[build] BUILD_NICE_LEVEL must be between 0 and 19, got: $BUILD_NICE_LEVEL" >&2
    exit 2
  fi
}

run_low_priority() {
  if command -v nice >/dev/null 2>&1; then
    nice -n "$BUILD_NICE_LEVEL" "$@"
  else
    "$@"
  fi
}

check_resources() {
  local available_memory_mb=""
  local total_memory_mb=""
  local swap_total_mb=""
  local free_disk_mb=""
  local heap_safety_memory_mb=$((BUILD_NODE_HEAP_MB + 256))
  local required_available_memory_mb="$BUILD_MIN_AVAILABLE_MEMORY_MB"

  if ((heap_safety_memory_mb > required_available_memory_mb)); then
    required_available_memory_mb="$heap_safety_memory_mb"
  fi

  if [[ -r /proc/meminfo ]]; then
    available_memory_mb="$(awk '/^MemAvailable:/ { print int($2 / 1024) }' /proc/meminfo)"
    total_memory_mb="$(awk '/^MemTotal:/ { print int($2 / 1024) }' /proc/meminfo)"
    swap_total_mb="$(awk '/^SwapTotal:/ { print int($2 / 1024) }' /proc/meminfo)"
    echo "[build] Memory: ${available_memory_mb} MB available / ${total_memory_mb} MB total; swap: ${swap_total_mb} MB"

    if ((total_memory_mb <= 2304 && swap_total_mb == 0)); then
      echo "[build] Warning: this is a low-memory server without swap; configuring at least 1 GB swap is recommended."
    fi

    if ((available_memory_mb < required_available_memory_mb)); then
      echo "[build] Refusing to build: only ${available_memory_mb} MB memory is available; at least ${required_available_memory_mb} MB is required." >&2
      echo "[build] Stop other processes, add swap, or use --ignore-resource-checks if you accept the risk." >&2
      exit 1
    fi
  else
    echo "[build] Memory preflight skipped: /proc/meminfo is unavailable on this system."
  fi

  free_disk_mb="$(df -Pk "$PROJECT_ROOT" | awk 'NR == 2 { print int($4 / 1024) }')"
  if [[ "$free_disk_mb" =~ ^[0-9]+$ ]]; then
    echo "[build] Disk: ${free_disk_mb} MB free"
    if ((free_disk_mb < BUILD_MIN_FREE_DISK_MB)); then
      echo "[build] Refusing to build: only ${free_disk_mb} MB disk space is free; at least ${BUILD_MIN_FREE_DISK_MB} MB is required." >&2
      echo "[build] Free disk space or use --ignore-resource-checks if you accept the risk." >&2
      exit 1
    fi
  else
    echo "[build] Disk preflight skipped: unable to determine free space."
  fi
}

while (($# > 0)); do
  case "$1" in
    --skip-install)
      INSTALL_DEPENDENCIES=0
      ;;
    --migrate)
      RUN_MIGRATIONS=1
      ;;
    --ignore-resource-checks)
      IGNORE_RESOURCE_CHECKS=1
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "[build] Unknown option: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
  shift
done

require_positive_integer BUILD_NODE_HEAP_MB "$BUILD_NODE_HEAP_MB"
require_positive_integer BUILD_MIN_AVAILABLE_MEMORY_MB "$BUILD_MIN_AVAILABLE_MEMORY_MB"
require_positive_integer BUILD_MIN_FREE_DISK_MB "$BUILD_MIN_FREE_DISK_MB"
require_positive_integer NEXT_BUILD_WORKERS "$NEXT_BUILD_WORKERS"
require_positive_integer NEXT_STATIC_GENERATION_CONCURRENCY "$NEXT_STATIC_GENERATION_CONCURRENCY"
require_nice_level

for command_name in bun node; do
  if ! command -v "$command_name" >/dev/null 2>&1; then
    echo "[build] Required command not found: $command_name" >&2
    exit 1
  fi
done

echo "[build] Project: $PROJECT_ROOT"
echo "[build] Bun: $(bun --version)"
echo "[build] Node: $(node --version)"
echo "[build] Low-resource profile: Node heap ${BUILD_NODE_HEAP_MB} MB, Next workers ${NEXT_BUILD_WORKERS}, static generation concurrency ${NEXT_STATIC_GENERATION_CONCURRENCY}, nice ${BUILD_NICE_LEVEL}"

if ((IGNORE_RESOURCE_CHECKS == 0)); then
  check_resources
else
  echo "[build] Warning: memory and disk preflight checks are disabled."
fi

if [[ "${NODE_OPTIONS:-}" != *"--max-old-space-size"* && "${NODE_OPTIONS:-}" != *"--max_old_space_size"* ]]; then
  export NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--max-old-space-size=$BUILD_NODE_HEAP_MB"
else
  echo "[build] Existing Node heap option detected; BUILD_NODE_HEAP_MB will not override it."
fi
export NEXT_BUILD_WORKERS
export NEXT_STATIC_GENERATION_CONCURRENCY
export NEXT_TELEMETRY_DISABLED="${NEXT_TELEMETRY_DISABLED:-1}"

if ((INSTALL_DEPENDENCIES == 1)); then
  echo "[build] Installing dependencies..."
  run_low_priority bun install --frozen-lockfile
fi

echo "[build] Building API, worker, and scheduler..."
run_low_priority bun run build:api

echo "[build] Building Web..."
run_low_priority bun run build:web

if ((RUN_MIGRATIONS == 1)); then
  echo "[build] Running database migrations..."
  run_low_priority bun run migrate
fi

echo "[build] Build completed successfully."
