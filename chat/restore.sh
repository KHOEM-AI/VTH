#!/usr/bin/env bash
# bash restore.sh <backup.tar.gz>
F=$(realpath "$1" 2>/dev/null); cd "$(dirname "$0")" || exit 1
tar tzf "$F" >/dev/null 2>&1 || { echo "ប្រើ: bash restore.sh <backup.tar.gz>"; exit 1; }
T=$(mktemp -d ./restore.XXXXXX) || exit 1
trap 'rm -rf "$T"' EXIT
tar xzf "$F" -C "$T" || exit 1
bash start.sh stop && bash backup.sh && rm -rf media users.json messages.jsonl groups.json && mv "$T"/* . && echo "✔ ស្ដាររួច រត់ ~/VTH/ai.sh ម្ដងទៀត"
