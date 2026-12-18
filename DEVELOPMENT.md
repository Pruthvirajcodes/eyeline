# Building Eyeline

On an Apple silicon Mac running macOS 14 or later, install the Xcode command line tools, then run

```sh
git clone https://github.com/Pruthvirajcodes/eyeline.git
cd eyeline
./build.sh
open ~/Applications/Eyeline.app
```

Quit Eyeline before rebuilding. The script signs the app locally, so macOS may ask for the microphone again after a rebuild.

The build is one `swiftc` call. It downloads the sherpa-onnx v2.0.4 libraries once, checks their SHA-256, and bundles them in `Contents/Frameworks`. Everything else is Apple frameworks. `./build.sh --zip Eyeline.zip` writes a zip for a release and leaves `~/Applications` alone.

## Layout

| File | |
| --- | --- |
| `main.swift` | Menu-bar item, menus, shortcuts, the script editor popover |
| `Island.swift` | The panel under the camera, its hover controls, dragging, keyboard focus |
| `ScriptView.swift` | Phrase wrapping and drawing of the script |
| `Prompter.swift` | Ties the microphone, the speech engine and the aligner to the island |
| `MicCapture.swift` | The default microphone through `AVAudioEngine` |
| `SpeechEngine.swift` | Picks a recognizer and feeds it audio |
| `SherpaBackend.swift` | Parakeet TDT v2 and Silero VAD v5 through sherpa-onnx, and the model download |
| `AudioConditioner.swift` | DC removal and gain before recognition |
| `ScriptAligner.swift` | Matches what was heard to the script |
| `ScriptEditor.swift`, `Settings.swift` | The editor and what is remembered between launches |
| `Icon.swift` | Draws the app icon |
| `Check.swift`, `CheckSpeech.swift` | Checks. Not part of the app. |

## Island

The island is a borderless, non-activating panel at status-bar level with `sharingType = .none`. It joins every Space and floats over full-screen apps. On a display with a notch the plate starts at the top edge and the script starts below the notch.

A click on the script makes the panel key without activating the app, so R, Space and the arrows work while Zoom stays in front. The edge of the island brightens while it has the keyboard. The buttons never take it. Only the script editor activates Eyeline, because typing needs it. Closing the editor gives the keyboard back to the app that had it.

The app is an accessory (`LSUIElement`), so it has no Dock icon and shows no menu bar until it is active. It still installs an Edit menu, which is what makes ⌘V, ⌘Z and ⌘A work in the script editor.

## Speech

`MicCapture` taps the input node of an `AVAudioEngine` and copies each buffer into a `CMSampleBuffer` for `SpeechEngine`. There is no capture session, and the Info.plist has no camera usage string. Pause and Hide stop the engine and remove the tap, which turns off the orange microphone indicator. Hide also unloads the recognizer.

With Parakeet selected, audio goes through `AudioConditioner`, Silero VAD v5 and Parakeet TDT 0.6B v2 (INT8). While the model downloads, or if it fails to load, Apple Speech takes over: SpeechAnalyzer on macOS 26 and later, `SFSpeechRecognizer` with on-device recognition before that.

Models install to `~/Library/Application Support/Eyeline/Models`. If that folder has none, Eyeline reads `~/Library/Application Support/Webcam/Models` and never writes to it. Set `EYELINE_MODELS_DIR` to use another folder.

`ScriptAligner` is pure and deterministic, so it is tested without audio.

## Checks

```sh
./check.sh             # all of the below
./check.sh --app       # build with warnings as errors, verify the signature, launch the binary from its bundle
./check.sh --speech    # aligner cases, the microphone bridge, then `say` audio through every engine
./check.sh --island    # the real island, menus and editor with synthetic events, then `say` audio through the whole app
./check.sh --mic       # two seconds of the real microphone
./check.sh --preview   # as --island, and saves the render to assets/island-preview.png
```

Check binaries carry the bundle ID `local.codetorso.Eyeline.check`, so they never touch the app's settings or permissions.

The island check takes real screen captures to prove they leave the island out. It needs Screen Recording access for the terminal it runs in and says so when it cannot tell. Set `EYELINE_SHOTS=/some/dir` to keep the captures. The check takes the keyboard for a few seconds while it types into the script editor, then hands it back.

The microphone check runs only where microphone access is already granted to the terminal. It never asks.

## Icon

`swift Icon.swift out.iconset` draws every size with Core Graphics. The 16, 32 and 64 pixel sizes have their own pixel grids so the bars land on whole pixels. `swift Icon.swift --png icon.png` writes the 512 pixel PNG the README uses.

## Launch film

`launch-film/` is the Three.js source of the launch film. `render_mac.mjs` renders frames or a video from `film.html` on a Mac. It needs Bun, Google Chrome and, for video, ffmpeg. Its usage is at the top of the file.

```sh
cd launch-film
bun install
bun render_mac.mjs --html film.html --out frame.png --width 1920 --height 1080 --times 0
```
