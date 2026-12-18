#!/bin/zsh
# Checks the app, the speech pipeline and the island on this Mac.
#
#   ./check.sh             all three
#   ./check.sh --app       build with warnings as errors, verify the signature, launch the binary
#   ./check.sh --speech    aligner cases, the microphone bridge, then `say` audio through every engine
#   ./check.sh --island    the real island, menus and script editor, then `say` audio through the whole app
#   ./check.sh --preview   as --island, and saves the render to assets/island-preview.png
#   ./check.sh --mic       two seconds of the real microphone, where access is already granted
set -euo pipefail
setopt extendedglob
cd "${0:A:h}"

SHERPA_LIB="$PWD/.cache/sherpa-onnx-v2.0.4/lib"
work=$(mktemp -d "$PWD/.test.XXXXXX")
trap 'rm -rf "$work"' EXIT
only=${1:-all}

# The app. This build also fetches the sherpa-onnx libraries the other checks link against.
if [[ $only == all || $only == --app || ! -f "$SHERPA_LIB/libsherpa-onnx-c-api.dylib" ]]; then
  SWIFTFLAGS=-warnings-as-errors ./build.sh --zip "$work/Eyeline.zip"
  ditto -x -k "$work/Eyeline.zip" "$work"
  app="$work/Eyeline.app"
  codesign --verify --deep --strict "$app"
  # dyld loads the bundled libraries before main runs, so a version line proves the bundle is whole.
  want="Eyeline $(plutil -extract CFBundleShortVersionString raw Info.plist)"
  got=$("$app/Contents/MacOS/Eyeline" --version)
  [[ "$got" == "$want" ]] || { echo "FAIL the built app printed '$got', expected '$want'" >&2; exit 1; }
  if grep -q NSCameraUsageDescription "$app/Contents/Info.plist"; then
    echo "FAIL Eyeline must not ask for the camera" >&2
    exit 1
  fi
  echo "app: no warnings, signature valid, $got launches from its bundle"
fi

# Check binaries get their own bundle ID so permissions and settings never touch the app's.
sed 's/local.codetorso.Eyeline/local.codetorso.Eyeline.check/' Info.plist > "$work/Info.plist"
link=(-import-objc-header third_party/sherpa-onnx/c-api.h -L "$SHERPA_LIB" -lsherpa-onnx-c-api
  -Xlinker -rpath -Xlinker "$SHERPA_LIB"
  -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker "$work/Info.plist")

if [[ $only == all || $only == --speech ]]; then
  swiftc -j 1 -swift-version 5 -target arm64-apple-macos14 $link \
    ScriptAligner.swift AudioConditioner.swift SherpaBackend.swift SpeechEngine.swift MicCapture.swift CheckSpeech.swift \
    -o "$work/SpeechCheck"
  phrase="Today we are testing live captions on a quiet Mac mini, and the teleprompter follows every word."
  say -o "$work/phrase.aiff" "$phrase"
  afconvert -f WAVE -d LEF32@48000 -c 1 "$work/phrase.aiff" "$work/mono48k-float.wav"
  afconvert -f WAVE -d LEI16@44100 -c 2 "$work/phrase.aiff" "$work/stereo44k-int16.wav"
  "$work/SpeechCheck" "$phrase" "$work/mono48k-float.wav" "$work/stereo44k-int16.wav"
fi

if [[ $only == all || $only == --island || $only == --preview || $only == --mic ]]; then
  sources=(*.swift~(Icon|CheckSpeech).swift)
  swiftc -j 1 -swift-version 5 -target arm64-apple-macos14 -D CHECK -warnings-as-errors $link \
    $sources -o "$work/AppCheck"
fi

if [[ $only == all || $only == --island || $only == --preview ]]; then
  # Real speech for the last part of the check. The silence in front covers the engine loading its model.
  phrase="Today we are testing the teleprompter on a quiet Mac mini, and the script follows every word I say."
  say -o "$work/live.aiff" "[[slnc 4000]] $phrase [[slnc 2500]]"
  afconvert -f WAVE -d LEF32@48000 -c 1 "$work/live.aiff" "$work/live.wav"
  "$work/AppCheck" --check-island "$work/island.png" --speech "$work/live.wav" "$phrase"
  [[ -s "$work/island.png" ]] || { echo "FAIL the island was not rendered" >&2; exit 1; }
  if [[ $only == --preview ]]; then
    cp "$work/island.png" assets/island-preview.png
    echo "Saved assets/island-preview.png"
  fi
fi

if [[ $only == all || $only == --mic ]]; then
  "$work/AppCheck" --check-mic
fi
