#!/usr/bin/env bash
# bash start.sh  |  bash start.sh stop
cd "$(dirname "$0")" || exit 1
for f in server.pid tunnel.pid; do [ -f $f ] && kill "$(cat $f)" 2>/dev/null; rm -f $f; done
[ "$1" = stop ] && { echo "បានបិទ"; exit 0; }
command -v cloudflared >/dev/null || pkg install -y cloudflared || exit 1
touch pass.txt
[ "$(wc -c < pass.txt 2>/dev/null || echo 0)" -ge 12 ] || node -e 'console.log(require("crypto").randomBytes(8).toString("hex"))' > pass.txt
touch open
PORT=8600 nohup node server.mjs > server.log 2>&1 & echo $! > server.pid
nohup cloudflared tunnel --protocol http2 --url http://127.0.0.1:8600 > tunnel.log 2>&1 & echo $! > tunnel.pid
for i in $(seq 30); do
  URL=$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' tunnel.log | grep -v '//api\.' | head -1)
  [ -n "$URL" ] && break; sleep 1
done
kill -0 "$(cat server.pid)" 2>/dev/null || { cat server.log; exit 1; }
[ -n "$URL" ] || { tail -5 tunnel.log; exit 1; }
printf '\n  Link:     %s\n  Invite:   %s\n\n' "$URL" "$(cat pass.txt)"
echo "  ចុះឈ្មោះ: $URL/#$(cat pass.txt)"
bash ~/VTH/chat/publish.sh "$URL" || echo "! push Link មិនបាន"
