#!/usr/bin/env bash
# bash restore.sh <backup.tar.gz>
set -euo pipefail
umask 077
F=$(realpath "${1:?ប្រើ: bash restore.sh <backup.tar.gz>}")
cd "$(dirname "$0")"
NAMES=$(tar tzf "$F")
if grep -qvE '^(users\.json|messages\.jsonl|groups\.json|blocks\.json|avatars\.json|media/([a-f0-9]{24}\.[a-z0-9]+)?)$' <<<"$NAMES"; then echo "✘ មានឯកសារចម្លែក"; exit 1; fi
if tar tvzf "$F" | grep -qv '^[-d]'; then echo "✘ មាន link ក្នុង Backup"; exit 1; fi
T=$(mktemp -d ./restore.XXXXXX); OLD=""; NEW=0; DONE=0
cleanup() {
  set +e
  if [ -n "$OLD" ] && [ "$DONE" = 0 ]; then
    [ "$NEW" = 1 ] && rm -rf users.json messages.jsonl groups.json blocks.json avatars.json media
    for f in "$OLD"/*; do [ -e "$f" ] && mv "$f" .; done
    echo "↩ បានត្រឡប់ទិន្នន័យចាស់"
    rmdir "$OLD"
  elif [ -n "$OLD" ]; then
    rm -rf "$OLD"
  fi
  rm -rf "$T"
}
trap cleanup EXIT
tar xzf "$F" -C "$T"
node check.mjs "$T"
bash start.sh stop
bash backup.sh
OLD=$(mktemp -d ./rollback.XXXXXX)
for f in users.json messages.jsonl groups.json blocks.json avatars.json media; do if [ -e "$f" ]; then mv "$f" "$OLD/"; fi; done
NEW=1
mv "$T"/* .
DONE=1
rm -f sessions.json
echo "✔ ស្ដាររួច រត់ ~/VTH/ai.sh restart"
