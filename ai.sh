#!/usr/bin/env bash
# ./ai.sh [start|stop|status|restart]  : KI + VTH + Chat
VTH="$HOME/VTH/khoem-now"
CHAT="$HOME/vth-chat"

up() { curl -s -o /dev/null --max-time 2 "$1"; }
alive() { [ -f "$1" ] && kill -0 "$(cat "$1")" 2>/dev/null; }
link() { grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "$CHAT/tunnel.log" | grep -v '//api\.' | head -1; }

wait_up() {
  for i in $(seq 20); do up "$2" && { echo "✔ $1"; return; }; sleep 1; done
  echo "✘ $1 (មើល log: $3)"
}

start() {
  if ! up http://127.0.0.1:5001/api/healthz; then
    (cd "$HOME/KI" && PORT=5001 nohup node --env-file-if-exists=.env src/server.mjs > "$HOME/ki.log" 2>&1 & echo $! > "$HOME/.vth-ki.pid")
  fi
  wait_up "KI  :5001" http://127.0.0.1:5001/api/healthz "~/ki.log"

  if ! up http://127.0.0.1:5177/VTH/; then
    (cd "$VTH" && nohup node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5177 --strictPort > "$HOME/vth.log" 2>&1 & echo $! > "$HOME/.vth-ui.pid")
  fi
  wait_up "VTH http://127.0.0.1:5177/VTH/" http://127.0.0.1:5177/VTH/ "~/vth.log"

  if alive "$CHAT/server.pid" && alive "$CHAT/tunnel.pid"; then
    printf '✔ Chat %s\n  Password: %s\n' "$(link)" "$(cat "$CHAT/pass.txt")"
  else
    bash "$CHAT/start.sh"
  fi
}

stop() {
  bash "$CHAT/start.sh" stop
  for f in "$HOME/.vth-ui.pid" "$HOME/.vth-ki.pid"; do
    alive "$f" && kill "$(cat "$f")"
    rm -f "$f"
  done
}

status() {
  up http://127.0.0.1:5001/api/healthz && echo "✔ KI" || echo "✘ KI"
  up http://127.0.0.1:5177/VTH/ && echo "✔ VTH" || echo "✘ VTH"
  alive "$CHAT/server.pid" && alive "$CHAT/tunnel.pid" && echo "✔ Chat $(link)" || echo "✘ Chat"
}

case "${1:-start}" in
  start|run) start ;;
  stop) stop ;;
  restart) stop; sleep 1; start ;;
  status|check) status ;;
  *) echo "./ai.sh [start|stop|status|restart]" ;;
esac
