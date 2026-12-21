#!/usr/bin/env bash
# SiteGate GPU Serving Cluster Manager (Problem 7 · Track A · hw-38a-6aagwb)
#
# Usage:
#   ./cluster.sh c1          1 process on GPU 0 (:8101), MAX_BATCH=1, nginx_c1.conf
#   ./cluster.sh c2          1 process on GPU 0 (:8101), MAX_BATCH=32 MAX_WAIT_MS=5, nginx_c2.conf
#   ./cluster.sh c3          4 processes on GPU 0 (:8101-8104) + 4 on GPU 1 (:8201-8204), nginx.conf
#   ./cluster.sh stop        Stop NGINX and all serve.py processes (never truncates NGINX logs)
#   ./cluster.sh stop-gpu1   SIGKILL all GPU 1 processes (:8201-8204) for failover test (NGINX untouched)
#   ./cluster.sh status      Show cluster health, listening ports, and GPU utilization
#
# Environment overrides:
#   HW_ROOT=/root/hw
#   RESULTS_TRAIN_DIR=/root/hw/results/train
#   SERVING_LOG_DIR=/root/hw/results/serving
#   AI_API_KEY=...           (auto-generated once into $HW_ROOT/api_key.env if unset)
#   MAX_BATCH=32             (applies to c2 and c3; c1 always uses 1)
#   MAX_WAIT_MS=5            (applies to c2 and c3; c1 always uses 0)
#   GPU_MEM_FRACTION=        (default 0.2125 for c3 on GPU; 0 for c1/c2/CPU)
#   LOAD_BASELINE=1          (1 = load both best.pt and baseline.pt)
#   PYTHON_BIN=              (auto-detected)
#   NGINX_BIN=nginx
#   READY_TIMEOUT=300
#   CPU_MODE=0               (set 1 to force CPU mode for local smoke tests)
#   SKIP_NGINX=0             (set 1 only for local tests without nginx binary)

set -u

SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
HW_ROOT=${HW_ROOT:-/root/hw}
RESULTS_TRAIN_DIR=${RESULTS_TRAIN_DIR:-$HW_ROOT/results/train}
SERVING_LOG_DIR=${SERVING_LOG_DIR:-$HW_ROOT/results/serving}
RUN_DIR=${RUN_DIR:-$HW_ROOT/serve}
API_KEY_ENV=${API_KEY_ENV:-$HW_ROOT/api_key.env}
API_KEY_CONF=${API_KEY_CONF:-$HW_ROOT/api_key.conf}
STATE_FILE="$RUN_DIR/cluster.state"
NGINX_PID_FILE=${NGINX_PID_FILE:-/tmp/sitegate-nginx.pid}
NGINX_BIN=${NGINX_BIN:-nginx}
LB_PORT=${LB_PORT:-8080}
READY_TIMEOUT=${READY_TIMEOUT:-300}
LOAD_BASELINE=${LOAD_BASELINE:-1}
CPU_MODE=${CPU_MODE:-0}
SKIP_NGINX=${SKIP_NGINX:-0}
TRAINED_MODEL_PATH=${TRAINED_MODEL_PATH:-$RESULTS_TRAIN_DIR/weights/best.pt}
BASELINE_MODEL_PATH=${BASELINE_MODEL_PATH:-$RESULTS_TRAIN_DIR/weights/baseline.pt}
TRAIN_CONFIG_PATH=${TRAIN_CONFIG_PATH:-$RESULTS_TRAIN_DIR/train-config.json}

mkdir -p "$SERVING_LOG_DIR" "$RUN_DIR"

say()  { echo "[cluster] $*"; }
die()  { echo "[cluster] ERROR: $*" >&2; exit 1; }
http_code() { curl -s -o /dev/null -m 3 -w '%{http_code}' "$1" 2>/dev/null || true; }
pid_alive() {
  local pid=$1
  [ -n "$pid" ] || return 1
  kill -0 "$pid" 2>/dev/null || return 1
  if [ -r "/proc/$pid/status" ]; then
    local st
    st=$(awk '/^State:/{print $2; exit}' "/proc/$pid/status" 2>/dev/null || true)
    [ "$st" = "Z" ] && return 1
  fi
  return 0
}

detect_python() {
  if [ -n "${PYTHON_BIN:-}" ]; then
    echo "$PYTHON_BIN"
    return
  fi
  local cand
  for cand in "$SCRIPT_DIR/.venv/bin/python" "$SCRIPT_DIR/../train/.venv/bin/python" python3 python; do
    if command -v "$cand" >/dev/null 2>&1 || [ -x "$cand" ]; then
      if "$cand" -c "import fastapi, uvicorn, ultralytics" >/dev/null 2>&1; then
        echo "$cand"
        return
      fi
    fi
  done
  command -v python3 || command -v python || die "python3 not found"
}

PYTHON_BIN=$(detect_python)

# ------------------------------------------------------------------ API key management (never printed)
ensure_api_key() {
  local key="${AI_API_KEY:-}"
  if [ -z "$key" ] && [ -s "$API_KEY_ENV" ]; then
    # shellcheck disable=SC1090
    set -a; . "$API_KEY_ENV"; set +a
    key="${AI_API_KEY:-}"
  fi
  if [ -z "$key" ]; then
    key=$("$PYTHON_BIN" -c "import secrets; print(secrets.token_urlsafe(32))") || die "failed to generate AI_API_KEY"
    ( umask 077; printf 'AI_API_KEY=%s\n' "$key" > "$API_KEY_ENV" )
    say "API key generated -> $API_KEY_ENV (chmod 600)"
  else
    if [ ! -s "$API_KEY_ENV" ]; then
      ( umask 077; printf 'AI_API_KEY=%s\n' "$key" > "$API_KEY_ENV" )
    fi
    say "API key loaded (source: env/$API_KEY_ENV)"
  fi
  chmod 600 "$API_KEY_ENV" 2>/dev/null || true
  ( umask 077; printf 'if ($http_authorization != "Bearer %s") { return 401 '\''{"error":"unauthorized"}\n'\''; }\n' "$key" > "$API_KEY_CONF" )
  chmod 600 "$API_KEY_CONF" 2>/dev/null || true
  export AI_API_KEY="$key"
}

# ------------------------------------------------------------------ process helpers
nginx_pids() {
  pgrep -f 'nginx: (master|worker)' 2>/dev/null || true
}

serve_pids() {
  pgrep -f 'uvicorn serve:app' 2>/dev/null || true
}

stop_nginx() {
  if [ -s "$NGINX_PID_FILE" ]; then
    local npid
    npid=$(cat "$NGINX_PID_FILE" 2>/dev/null || true)
    if [ -n "$npid" ] && pid_alive "$npid"; then
      kill -QUIT "$npid" 2>/dev/null || true
      for _ in $(seq 1 20); do
        pid_alive "$npid" || break
        sleep 0.25
      done
      pid_alive "$npid" && kill -9 "$npid" 2>/dev/null || true
    fi
  fi
  local leftover
  leftover=$(nginx_pids)
  if [ -n "$leftover" ]; then
    # shellcheck disable=SC2086
    kill -QUIT $leftover 2>/dev/null || true
    sleep 1
    leftover=$(nginx_pids)
    # shellcheck disable=SC2086
    [ -n "$leftover" ] && kill -9 $leftover 2>/dev/null || true
  fi
  rm -f "$NGINX_PID_FILE"
}

cmd_stop() {
  local quiet=${1:-}
  local n_before s_before
  n_before=$(nginx_pids | wc -w)
  s_before=$(serve_pids | wc -w)

  # Close NGINX first, then FastAPI servers (never touch /root/hw/results/serving/nginx_*.log)
  stop_nginx

  local pidf pid
  for pidf in "$RUN_DIR"/server_*.pid; do
    [ -f "$pidf" ] || continue
    pid=$(cat "$pidf" 2>/dev/null || true)
    [ -n "$pid" ] && kill "$pid" 2>/dev/null || true
  done
  local spids
  spids=$(serve_pids)
  # shellcheck disable=SC2086
  [ -n "$spids" ] && kill $spids 2>/dev/null || true

  for _ in $(seq 1 20); do
    [ -z "$(serve_pids)" ] && break
    sleep 0.5
  done
  spids=$(serve_pids)
  # shellcheck disable=SC2086
  [ -n "$spids" ] && kill -9 $spids 2>/dev/null || true

  rm -f "$RUN_DIR"/server_*.pid "$STATE_FILE"
  [ -z "$quiet" ] && say "stopped (nginx=$n_before, servers=$s_before); logs preserved in $SERVING_LOG_DIR"
  return 0
}

# ------------------------------------------------------------------ NGINX startup
prepare_nginx_conf() {
  local src_conf=$1
  # Copy the committed secret-free configs into $SERVING_LOG_DIR for submission evidence
  for f in nginx.conf nginx_c1.conf nginx_c2.conf; do
    [ -f "$SCRIPT_DIR/$f" ] && cp -f "$SCRIPT_DIR/$f" "$SERVING_LOG_DIR/$f" 2>/dev/null || true
  done
  if [ "$SERVING_LOG_DIR" = "/root/hw/results/serving" ] && [ "$API_KEY_CONF" = "/root/hw/api_key.conf" ] && [ "$NGINX_PID_FILE" = "/tmp/sitegate-nginx.pid" ]; then
    echo "$src_conf"
  else
    local rendered="$RUN_DIR/$(basename "$src_conf")"
    sed -e "s|/root/hw/results/serving|$SERVING_LOG_DIR|g" \
        -e "s|/root/hw/api_key.conf|$API_KEY_CONF|g" \
        -e "s|/tmp/sitegate-nginx.pid|$NGINX_PID_FILE|g" \
        "$src_conf" > "$rendered"
    echo "$rendered"
  fi
}

start_nginx() {
  local conf_src=$1
  if [ "$SKIP_NGINX" = "1" ]; then
    say "SKIP_NGINX=1 -> skipping nginx start"
    return 0
  fi
  command -v "$NGINX_BIN" >/dev/null 2>&1 || die "nginx binary '$NGINX_BIN' not found (install with: apt-get install -y nginx)"
  local conf
  conf=$(prepare_nginx_conf "$conf_src")
  "$NGINX_BIN" -t -c "$conf" > "$RUN_DIR/nginx_test.log" 2>&1 || {
    cat "$RUN_DIR/nginx_test.log" >&2
    cmd_stop quiet
    die "nginx config test failed for $conf"
  }
  "$NGINX_BIN" -c "$conf" || {
    cmd_stop quiet
    die "failed to start nginx with $conf"
  }
  local i
  for i in $(seq 1 40); do
    if [ "$(http_code "http://127.0.0.1:$LB_PORT/lb/health")" = "200" ]; then
      return 0
    fi
    sleep 0.25
  done
  tail -20 "$SERVING_LOG_DIR/nginx_error.log" 2>/dev/null >&2 || true
  cmd_stop quiet
  die "nginx did not become healthy on 127.0.0.1:$LB_PORT"
}

# ------------------------------------------------------------------ server launch & wait
launch_worker() {
  local gpu=$1 port=$2 max_batch=$3 max_wait_ms=$4 mem_frac=$5
  (
    cd "$SCRIPT_DIR"
    export CUDA_VISIBLE_DEVICES="$gpu"
    export SERVER_ID="gpu${gpu}-${port}"
    export HW_ROOT RESULTS_TRAIN_DIR TRAINED_MODEL_PATH BASELINE_MODEL_PATH TRAIN_CONFIG_PATH LOAD_BASELINE
    export MAX_BATCH="$max_batch"
    export MAX_WAIT_MS="$max_wait_ms"
    export GPU_MEM_FRACTION="$mem_frac"
    export AI_API_KEY
    export YOLO_VERBOSE=False
    export OMP_NUM_THREADS="${OMP_NUM_THREADS:-4}"
    if [ "$CPU_MODE" = "1" ]; then
      export DEVICE=cpu
    fi
    nohup "$PYTHON_BIN" -m uvicorn serve:app \
      --host 127.0.0.1 --port "$port" --workers 1 --no-access-log \
      > "$RUN_DIR/server_${port}.log" 2>&1 < /dev/null &
    echo $! > "$RUN_DIR/server_${port}.pid"
  )
}

wait_workers_ready() {
  local t0=$1
  shift
  local ports=("$@")
  local total=${#ports[@]} ready last=-1 port pid code
  while :; do
    ready=0
    for port in "${ports[@]}"; do
      code=$(http_code "http://127.0.0.1:$port/health")
      if [ "$code" = "200" ]; then
        ready=$((ready + 1))
      else
        pid=$(cat "$RUN_DIR/server_${port}.pid" 2>/dev/null || true)
        if [ -z "$pid" ] || ! pid_alive "$pid"; then
          say "server on port $port exited prematurely. Log tail:"
          tail -30 "$RUN_DIR/server_${port}.log" >&2 || true
          cmd_stop quiet
          die "server on port $port died during startup"
        fi
      fi
    done
    if [ "$ready" != "$last" ]; then
      say "servers ready: $ready/$total ($(( $(date +%s) - t0 ))s)"
      last=$ready
    fi
    [ "$ready" = "$total" ] && return 0
    if [ $(( $(date +%s) - t0 )) -gt "$READY_TIMEOUT" ]; then
      cmd_stop quiet
      die "timeout after ${READY_TIMEOUT}s: only $ready/$total servers ready"
    fi
    sleep 1
  done
}

verify_nginx_upstreams() {
  local total=$1
  if [ "$SKIP_NGINX" = "1" ]; then
    return 0
  fi
  local seen="" i up count
  for i in $(seq 1 $((total * 3))); do
    up=$(curl -s -o /dev/null -m 5 -D - "http://127.0.0.1:$LB_PORT/health" 2>/dev/null \
         | tr -d '\r' | awk 'tolower($1)=="x-upstream:"{print $2}')
    [ -z "$up" ] && continue
    case " $seen " in
      *" $up "*) ;;
      *) seen="$seen $up" ;;
    esac
  done
  count=$(echo "$seen" | wc -w)
  if [ "$count" -lt "$total" ]; then
    say "WARNING: reached $count/$total upstreams through nginx ($seen)"
    [ "$count" -eq 0 ] && { cmd_stop quiet; die "nginx reached 0 upstreams"; }
  else
    say "verified nginx reaches all $count/$total upstreams:$seen"
  fi
}

check_weights() {
  [ -f "$TRAINED_MODEL_PATH" ] || die "trained model not found: $TRAINED_MODEL_PATH"
  if [ "$LOAD_BASELINE" != "0" ]; then
    [ -f "$BASELINE_MODEL_PATH" ] || die "baseline model not found: $BASELINE_MODEL_PATH (set LOAD_BASELINE=0 to skip)"
  fi
}

start_mode() {
  local mode=$1
  check_weights

  if [ "$CPU_MODE" != "1" ] && command -v nvidia-smi >/dev/null 2>&1; then
    local gpus_have
    gpus_have=$(nvidia-smi --query-gpu=index --format=csv,noheader 2>/dev/null | wc -l || echo 0)
    if [ "$mode" = "c3" ] && [ "$gpus_have" -lt 2 ]; then
      die "c3 requires 2 GPUs, found $gpus_have (set CPU_MODE=1 for local CPU test)"
    fi
    if [ "$gpus_have" -lt 1 ]; then
      die "no GPU detected by nvidia-smi (set CPU_MODE=1 for local CPU test)"
    fi
  elif [ "$CPU_MODE" != "1" ]; then
    say "nvidia-smi not found -> falling back to CPU_MODE=1"
    CPU_MODE=1
  fi

  local t0
  t0=$(date +%s)
  cmd_stop quiet
  ensure_api_key

  local ports=() nginx_conf="" max_batch max_wait_ms mem_frac
  case "$mode" in
    c1)
      max_batch=1
      max_wait_ms=0
      mem_frac=0
      nginx_conf="$SCRIPT_DIR/nginx_c1.conf"
      say "starting c1: 1 process on GPU 0 (:8101), MAX_BATCH=1, MAX_WAIT_MS=0"
      launch_worker 0 8101 "$max_batch" "$max_wait_ms" "$mem_frac"
      ports=(8101)
      ;;
    c2)
      max_batch=${MAX_BATCH:-32}
      max_wait_ms=${MAX_WAIT_MS:-5}
      mem_frac=0
      nginx_conf="$SCRIPT_DIR/nginx_c2.conf"
      say "starting c2: 1 process on GPU 0 (:8101), MAX_BATCH=$max_batch, MAX_WAIT_MS=$max_wait_ms"
      launch_worker 0 8101 "$max_batch" "$max_wait_ms" "$mem_frac"
      ports=(8101)
      ;;
    c3)
      max_batch=${MAX_BATCH:-32}
      max_wait_ms=${MAX_WAIT_MS:-5}
      if [ "$CPU_MODE" = "1" ]; then
        mem_frac=0
      else
        mem_frac=${GPU_MEM_FRACTION:-0.2125}
      fi
      nginx_conf="$SCRIPT_DIR/nginx.conf"
      say "starting c3: GPU 0 (:8101-8104) + GPU 1 (:8201-8204), MAX_BATCH=$max_batch, MAX_WAIT_MS=$max_wait_ms"
      local p
      for p in 8101 8102 8103 8104; do
        launch_worker 0 "$p" "$max_batch" "$max_wait_ms" "$mem_frac"
        ports+=("$p")
      done
      for p in 8201 8202 8203 8204; do
        launch_worker 1 "$p" "$max_batch" "$max_wait_ms" "$mem_frac"
        ports+=("$p")
      done
      ;;
    *)
      die "unknown mode: $mode"
      ;;
  esac

  wait_workers_ready "$t0" "${ports[@]}"
  start_nginx "$nginx_conf"
  verify_nginx_upstreams "${#ports[@]}"

  local started_utc
  started_utc=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  cat > "$STATE_FILE" <<EOF
MODE=$mode
PORTS="${ports[*]}"
MAX_BATCH=$max_batch
MAX_WAIT_MS=$max_wait_ms
NGINX_CONF=$nginx_conf
STARTED_UTC=$started_utc
CPU_MODE=$CPU_MODE
EOF
  say "READY ($mode) in $(( $(date +%s) - t0 ))s: nginx :$LB_PORT -> [${ports[*]}]"
}

# ------------------------------------------------------------------ stop-gpu1 (failover)
cmd_stop_gpu1() {
  local gpu1_ports=(8201 8202 8203 8204)
  local pids=() killed_ports=() port pid
  for port in "${gpu1_ports[@]}"; do
    pid=$(cat "$RUN_DIR/server_${port}.pid" 2>/dev/null || true)
    if [ -n "$pid" ] && pid_alive "$pid"; then
      pids+=("$pid")
      killed_ports+=("127.0.0.1:$port")
    else
      # Fallback: match uvicorn process bound to this port
      pid=$(pgrep -f "uvicorn serve:app .*--port ${port}( |$)" 2>/dev/null | head -n 1 || true)
      if [ -n "$pid" ]; then
        pids+=("$pid")
        killed_ports+=("127.0.0.1:$port")
      fi
    fi
  done

  if [ "${#pids[@]}" -eq 0 ]; then
    die "no running GPU 1 processes found on ports 8201-8204"
  fi

  local stop_utc
  stop_utc=$(date -u +%Y-%m-%dT%H:%M:%S.%3NZ)
  # One SIGKILL call so all GPU 1 workers die simultaneously without notifying NGINX
  kill -9 "${pids[@]}" 2>/dev/null || true

  local left=1 i
  for i in $(seq 1 50); do
    left=0
    for pid in "${pids[@]}"; do
      pid_alive "$pid" && left=$((left + 1))
    done
    [ "$left" -eq 0 ] && break
    sleep 0.02
  done
  [ "$left" -eq 0 ] || die "$left GPU 1 process(es) still alive after SIGKILL"

  rm -f "$RUN_DIR"/server_820*.pid
  if [ -f "$STATE_FILE" ]; then
    printf 'STOP_GPU1_UTC=%s\nSTOPPED_UPSTREAMS="%s"\n' "$stop_utc" "${killed_ports[*]}" >> "$STATE_FILE"
  fi
  say "stop-gpu1 at $stop_utc: killed ${#pids[@]} process(es) [${killed_ports[*]}]; GPU 0 and NGINX untouched"
}

# ------------------------------------------------------------------ status
cmd_status() {
  if [ -f "$STATE_FILE" ]; then
    # shellcheck disable=SC1090
    . "$STATE_FILE"
    say "mode=${MODE:-unknown} started=${STARTED_UTC:-unknown} max_batch=${MAX_BATCH:-?} max_wait_ms=${MAX_WAIT_MS:-?}"
  else
    say "mode=(not running)"
  fi

  local port pid code
  for port in 8101 8102 8103 8104 8201 8202 8203 8204; do
    pid=$(cat "$RUN_DIR/server_${port}.pid" 2>/dev/null || true)
    code=$(http_code "http://127.0.0.1:$port/health")
    if [ -n "$pid" ] || [ "$code" != "000" ]; then
      printf '  127.0.0.1:%s  pid=%-7s  health=%s\n' "$port" "${pid:--}" "$code"
    fi
  done

  local npid ncode
  npid=$(cat "$NGINX_PID_FILE" 2>/dev/null || true)
  ncode=$(http_code "http://127.0.0.1:$LB_PORT/lb/health")
  printf '  nginx :%s     pid=%-7s  health=%s  procs=%s\n' "$LB_PORT" "${npid:--}" "$ncode" "$(nginx_pids | wc -w)"

  if command -v nvidia-smi >/dev/null 2>&1; then
    nvidia-smi --query-gpu=index,name,memory.used,memory.total,utilization.gpu --format=csv,noheader 2>/dev/null | sed 's/^/  gpu /' || true
  fi
}

# ------------------------------------------------------------------ dispatch
case "${1:-}" in
  c1|c2|c3)  start_mode "$1" ;;
  stop)      cmd_stop ;;
  stop-gpu1) cmd_stop_gpu1 ;;
  status)    cmd_status ;;
  *)
    echo "Usage: $0 {c1|c2|c3|stop|stop-gpu1|status}" >&2
    exit 2
    ;;
esac
