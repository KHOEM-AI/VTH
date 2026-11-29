#!/usr/bin/env bash
# Link phone media (~/storage) into public/ so the vault can show it.
# Local only: these folders are git-ignored and never pushed.
# MEDIA_MODE=copy bash import-media.sh   -> copy files instead of linking
set -u
cd "$(dirname "$0")"

STORAGE="$HOME/storage"
MODE="${MEDIA_MODE:-link}"

[ -d "$STORAGE" ] || { echo "Run termux-setup-storage first."; exit 1; }

import() { # category, extension regex, source folders...
  local category="$1" pattern="$2" dir file dest count=0
  shift 2
  mkdir -p "public/$category"
  for dir in "$@"; do
    [ -d "$STORAGE/$dir" ] || continue
    while IFS= read -r -d '' file; do
      dest="public/$category/$(basename "$file")"
      if [ -e "$dest" ] || [ -L "$dest" ]; then continue; fi
      if [ "$MODE" = copy ]; then cp "$file" "$dest"; else ln -s "$file" "$dest"; fi
      count=$((count + 1))
    done < <(find -L "$STORAGE/$dir" -maxdepth 1 -type f ! -name '.*' \
      -regextype posix-extended -iregex ".*\.($pattern)" -print0)
  done
  echo "$category: +$count"
}


import photos    'jpg|jpeg|png|gif|webp'            dcim/Camera pictures
import videos    'mp4|mov|mkv|webm|avi|3gp'         dcim/Camera movies movies/Telegram dcim/Screenshots downloads
import audio     'mp3|wav|m4a|ogg|flac|aac|opus'    music podcasts downloads
import documents 'pdf|txt|md|doc|docx'              documents downloads

bash generate-manifest.sh
