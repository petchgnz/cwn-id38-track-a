# B12 progress
All files written in app/dashboard/: server.mjs common.mjs vast_shot.mjs timelapse.mjs backcheck.mjs gif.sh README.md package.json .gitignore
Verified (dry run SSH_HOST=local, fake hw dir /tmp/sgfake): dashboard renders 1280x720 4 panels; timelapse frames 77KB q70 1280x720 + copy to frames/; backcheck mp4 h264 1280x720 with blur+overlay; VAST_STATE-in-repo guard.
Remaining: none except gif.sh realistic-size check.
