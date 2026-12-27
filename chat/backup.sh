#!/usr/bin/env bash
cd "$(dirname "$0")" || exit 1
mkdir -p ~/vth-chat-backups
OUT=~/vth-chat-backups/chat-$(date +%Y%m%d-%H%M%S).tar.gz
touch users.json messages.jsonl; mkdir -p media
tar czf "$OUT" users.json messages.jsonl media && echo "✔ $OUT" || exit 1
TOKEN=$(sed -n 's/^KI_API_TOKEN=//p' ~/KI/.env 2>/dev/null | tr -d "\"'\r")
if [ -n "$TOKEN" ] && [ "$(wc -c < "$OUT")" -le 20971520 ]; then
  curl -sf -o /dev/null -H "x-ki-token: $TOKEN" -H "Content-Type: application/gzip" --data-binary @"$OUT" \
    "http://127.0.0.1:5001/v1/files?name=$(basename "$OUT")" && echo "✔ ចម្លងទៅ KI Storage"
fi
