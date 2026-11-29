#!/usr/bin/env bash
# Regenerate public/manifest.json (run after adding or removing media).
cd "$(dirname "$0")" && node generate-manifest.mjs
