#!/usr/bin/env bash
#
# [Round-8] Dev-server crash supervisor.
#
# Why this exists: the sandbox's container boot driver starts `bun run dev`
# once at boot (see /tmp/boot-timeline.log, step "custom dev script"). On
# 2026-11-12 that boot-spawned server died mid-session (suspected OOM during
# heavy dev-mode compiling) and NOTHING ever restarted it — the preview panel
# and the published URL then returned "refused to connect" until the next
# full container boot. Agent-spawned processes cannot persist in this sandbox
# (cgroup teardown, AUDIT-REPORT ENV-4), so the only durable lever is making
# the boot entrypoint itself self-healing: if `next dev` dies for any reason,
# the supervisor restarts it inside the driver's own (persistent) process
# tree. Preflight runs before every attempt, so env/db self-healing applies
# to every restart, not just the first boot.
#
# Restart policy: exponential backoff 3s -> 6s -> 12s -> 24s -> 48s -> 60s cap
# for fast-failure loops (e.g. port conflicts, bad env); backoff resets after
# any stable run of >= 600s. TERM/INT stops the supervisor and its children
# cleanly (used by `timeout`-based keepers and container teardown).

set -u

# Repo root derived from this file's location — never cwd-dependent (cf. [A2-14]).
cd "$(dirname "$0")/.." || exit 1

LOG="dev.log"
NEXT_BIN="./node_modules/.bin/next"
PORT=3000

term=0
trap 'term=1' TERM INT

backoff=3

echo "[dev-supervisor] started (pid $$, port ${PORT})" >> "$LOG"

while [ "$term" -eq 0 ]; do
  if [ ! -x "$NEXT_BIN" ]; then
    echo "[dev-supervisor] ${NEXT_BIN} missing — did dependencies install? retry in ${backoff}s" >> "$LOG"
    sleep "$backoff"
    if [ "$backoff" -lt 60 ]; then backoff=$((backoff * 2)); fi
    continue
  fi

  if ! bun scripts/preflight.ts >> "$LOG" 2>&1; then
    echo "[dev-supervisor] preflight failed — retry in ${backoff}s" >> "$LOG"
    sleep "$backoff"
    if [ "$backoff" -lt 60 ]; then backoff=$((backoff * 2)); fi
    continue
  fi

  started=$(date +%s)
  "$NEXT_BIN" dev -p "$PORT" 2>&1 | tee -a "$LOG" &
  job=$!
  wait "$job"
  code=$?
  now=$(date +%s)
  uptime=$((now - started))

  # A trapped TERM/INT means we are being stopped deliberately — do not restart.
  if [ "$term" -ne 0 ]; then
    break
  fi

  # Stable for >= 10 min before dying? Treat as a one-off crash: reset backoff.
  if [ "$uptime" -ge 600 ]; then
    backoff=3
  fi

  echo "[dev-supervisor] next dev exited (code ${code}) after ${uptime}s — restart in ${backoff}s" >> "$LOG"
  sleep "$backoff"

  if [ "$uptime" -lt 600 ] && [ "$backoff" -lt 60 ]; then
    backoff=$((backoff * 2))
  fi
done

kill $(jobs -p) 2>/dev/null
wait 2>/dev/null
echo "[dev-supervisor] stopped cleanly" >> "$LOG"
exit 0
