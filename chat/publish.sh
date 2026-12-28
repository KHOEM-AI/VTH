#!/usr/bin/env bash
cd ~/VTH || exit 1
F=khoem-now/public/chat-url.txt
echo "$1" > "$F"
git add "$F" || exit 1
git diff --cached --quiet -- "$F" || git commit -qm "Chat: update link" -- "$F" || exit 1
git push -q || exit 1
echo "  Link ថេរ: https://khoem-ai.github.io/VTH/chat.html#$(cat ~/vth-chat/pass.txt)"
