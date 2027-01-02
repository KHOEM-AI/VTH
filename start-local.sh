#!/data/data/com.termux/files/usr/bin/bash
# Started by the VTH app: run KI (:5001) and the local VTH page (:5177) if they are not running.
up() { curl -s -o /dev/null --max-time 2 "$1"; }
up http://127.0.0.1:5001/api/healthz || (cd "$HOME/KI" && PORT=5001 nohup node --env-file-if-exists=.env src/server.mjs > "$HOME/ki.log" 2>&1 &)
up http://127.0.0.1:5177/VTH/ || (cd "$HOME/VTH/khoem-now" && nohup node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5177 --strictPort > "$HOME/vth.log" 2>&1 &)
