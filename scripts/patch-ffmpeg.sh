#!/bin/sh
# Remotion's bundled ffmpeg/ffprobe (2026 builds, chained fixups) crash at
# launch on macOS 12 + OCLP: dyld can't resolve _AVCaptureDeviceTypeContinuityCamera
# from AVFoundation via libavdevice.dylib. The system ffmpeg from evermeet.cx
# uses lazy binding and works fine for file encoding.
# Replaces the bundled binaries with wrapper scripts. Idempotent; originals
# are kept next to the wrappers as <name>.orig-remotion.
set -e

DIR="$(cd "$1" && pwd)"

for name in ffmpeg ffprobe; do
  target="$DIR/$name"
  if [ -f "$target" ] && head -1 "$target" | grep -q '^#!'; then
    # already a wrapper
    continue
  fi
  if [ -f "$target" ] || [ -L "$target" ]; then
    if [ "$name" = ffmpeg ]; then
      src="${REMOTION_FFMPEG_EXECUTABLE:-/usr/local/bin/ffmpeg}"
    else
      src="${REMOTION_FFPROBE_EXECUTABLE:-/usr/local/bin/ffprobe}"
    fi
    if [ ! -x "$src" ]; then
      echo "patch-ffmpeg: $src not executable, leaving bundled $name untouched" >&2
      continue
    fi
    if [ -e "$target.orig-remotion" ]; then
      rm "$target"
    else
      mv "$target" "$target.orig-remotion"
    fi
    printf '#!/bin/sh\nexec %s "$@"\n' "$src" > "$target"
    chmod +x "$target"
    echo "patch-ffmpeg: $target -> $src (original: $target.orig-remotion)"
  fi
done
