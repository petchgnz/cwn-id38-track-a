#!/usr/bin/env bash
# SiteGate · webm/mp4 → GIF for evidence/gif/ (block B12)
# GIF 10 fps · width 960 px · ≤ 20 s · ≤ 3 MB (README "เพดานขนาดไฟล์"); palette 2-pass; shrinks colours until ≤ 3 MB.
#
#   dashboard/gif.sh <input.webm|mp4> <output.gif> [start_seconds] [duration_seconds ≤ 20]
#   e.g. dashboard/gif.sh test-results/gpu-load/video.webm ../evidence/gif/gpu-load.gif 25 20
set -euo pipefail

if [ $# -lt 2 ]; then
  echo "usage: $0 <input.webm> <output.gif> [start_s] [duration_s<=20]" >&2; exit 2
fi
IN=$1; OUT=$2; SS=${3:-0}; DUR=${4:-20}
MAX_BYTES=$((3 * 1024 * 1024))
command -v ffmpeg >/dev/null || { echo "ffmpeg not found" >&2; exit 2; }
[ -f "$IN" ] || { echo "input not found: $IN" >&2; exit 2; }
awk -v d="$DUR" 'BEGIN{exit !(d>0 && d<=20)}' || { echo "duration must be 0 < d <= 20 s" >&2; exit 2; }
mkdir -p "$(dirname "$OUT")"
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT

make_gif() { # $1 = max colours, $2 = dither
  local f="fps=10,scale=960:-2:flags=lanczos"
  ffmpeg -hide_banner -loglevel error -y -ss "$SS" -t "$DUR" -i "$IN" \
    -vf "$f,palettegen=max_colors=$1:stats_mode=diff" "$TMP/pal.png"
  ffmpeg -hide_banner -loglevel error -y -ss "$SS" -t "$DUR" -i "$IN" -i "$TMP/pal.png" \
    -lavfi "$f[x];[x][1:v]paletteuse=dither=$2:diff_mode=rectangle" -loop 0 -t "$DUR" "$OUT"
}

size=0
for c in "256 bayer:bayer_scale=5" "128 bayer:bayer_scale=5" "64 bayer:bayer_scale=4" "32 none"; do
  set -- $c
  make_gif "$1" "$2"
  size=$(stat -c %s "$OUT")
  echo "gif: colours=$1 → $size bytes"
  [ "$size" -le "$MAX_BYTES" ] && break
done

dur=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$OUT" 2>/dev/null || echo "?")
w=$(ffprobe -v error -select_streams v:0 -show_entries stream=width -of csv=p=0 "$OUT" 2>/dev/null || echo "?")
echo "$OUT · ${size} bytes · width ${w} px · ${dur} s · 10 fps"
if [ "$size" -gt "$MAX_BYTES" ]; then
  echo "ERROR: still > 3 MB — shorten the clip (4th arg) or crop the input" >&2; exit 1
fi
