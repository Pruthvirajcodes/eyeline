<p align="center">
  <img src="icon.png" width="96" alt="">
</p>
<h1 align="center">Eyeline</h1>
<p align="center">
  <img src="https://img.shields.io/badge/macOS-14%2B-222222?style=flat-square&amp;logo=apple&amp;logoColor=white" alt="macOS 14+">
  <img src="https://img.shields.io/badge/Mac-Apple%20silicon-222222?style=flat-square" alt="Apple silicon">
</p>

<p align="center">
  A teleprompter that sits right under your webcam lens and follows your voice.<br>
  Speech runs on your Mac with Parakeet TDT v2 and Silero VAD v5. Nothing leaves it.<br>
  macOS leaves the script out of screen sharing and recordings, so a shared screen in Zoom, Meet or OBS does not show it.
</p>

<p align="center">
  <strong><a href="https://github.com/Pruthvirajcodes/eyeline/releases/latest/download/Eyeline.zip">↓ Download for Mac</a></strong>
  · <a href="DEVELOPMENT.md">Build from source</a>
</p>

<p align="center">
  <img src="assets/island-preview.png" width="348" alt="The script in short lines, with the next word underlined in gold">
</p>

Eyeline needs the microphone and nothing else. It never opens the camera, so it runs next to Zoom, Meet, OBS, Loom or FaceTime without getting in their way.

The line you are saying stays in the top row and the rows below move up as you speak, so your eyes rest in one spot under the lens. Skip a word or go off script and it keeps your place. Stop talking and it waits.

## Using it

Eyeline lives in the menu bar. The island hangs from the top of the screen. Point at it for pause, restart, edit and hide.

| | |
| --- | --- |
| Edit the script | `⌘E`, or the menu-bar icon |
| Paste a script and start | `⌥⌘V` |
| Line it up with an off-center camera | Drag the island sideways. Double-click to center it. |
| Move it to another display | Recenter Island, from that display's menu bar |
| Text size | Small, Medium or Large |

Click the script and the island takes the keyboard without bringing Eyeline forward.

| Key | |
| --- | --- |
| `Space` | Pause or resume listening |
| `R` or `⌘R` | Restart from the first word |
| `←` `→` | Step back or forward a word |
| `⌘+` `⌘−` | Larger or smaller text |
| `Esc` | Give the keyboard back to the app in front |

Pause and Hide close the microphone at once.

## First launch

The app is signed locally, not notarized, so macOS blocks the first open. Allow it in System Settings → Privacy & Security → Open Anyway. On macOS 14, right-click → Open also works.

The first run downloads the Parakeet model, about 480 MB, into `~/Library/Application Support/Eyeline/Models`. Apple Speech follows the script until it is ready. If the [Webcam](https://github.com/Pruthvirajcodes/Webcam) app already downloaded the model, Eyeline uses that copy. Pick Engine → Apple Speech to stop the download and stay on Apple's recognizer.

## License

MIT
