#!/usr/bin/env bash
cd "$(dirname "$0")" || exit 1
mkdir -p ~/vth-chat-backups
OUT=~/vth-chat-backups/chat-$(date +%Y%m%d-%H%M%S).tar.gz
mkdir -p media
FILES=(media); for f in users.json messages.jsonl groups.json blocks.json avatars.json; do if [ -s "$f" ]; then FILES+=("$f"); else echo "! $f មិនមាន ឬទទេ"; fi; done
umask 077
tar czf "$OUT" "${FILES[@]}" && echo "✔ $OUT" || exit 1
TOKEN=$(sed -n 's/^KI_API_TOKEN=//p' ~/KI/.env 2>/dev/null | tr -d "\"'\r")
if [ -n "$TOKEN" ] && [ "$(wc -c < "$OUT")" -le 20971520 ]; then
  curl -sf -o /dev/null -H "x-ki-token: $TOKEN" -H "Content-Type: application/gzip" --data-binary @"$OUT" \
    "http://127.0.0.1:5001/v1/files?name=$(basename "$OUT")" && echo "✔ ចម្លងទៅ KI Storage"
fi
exit 0
