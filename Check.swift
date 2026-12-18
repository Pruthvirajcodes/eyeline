import AppKit
import AVFoundation

// Drives the real island, menus and script editor with synthetic speech events and key presses.
// The microphone stays closed. Compiled only into the check binary (`-D CHECK`).

/// Whoever had the keyboard before the check launched.
private var appInFront: NSRunningApplication?
private var passed = 0

private let checkBundleID = "local.codetorso.Eyeline.check"

/// Checks run on a Mac someone may be typing on. Give the keyboard back whenever the check does not need it.
private func handBackFocus() {
    guard let appInFront, appInFront.processIdentifier != ProcessInfo.processInfo.processIdentifier, !appInFront.isTerminated else { return }
    NSApp.yieldActivation(to: appInFront)
    appInFront.activate(from: .current, options: [])
}

private func fail(_ message: String) -> Never {
    print("FAIL", message)
    handBackFocus()
    UserDefaults.standard.removePersistentDomain(forName: checkBundleID)
    exit(1)
}

private func ok(_ condition: @autoclosure () -> Bool, _ what: @autoclosure () -> String) {
    if condition() { passed += 1 } else { fail(what()) }
}

private func wait(_ seconds: TimeInterval, until done: () -> Bool = { false }) {
    let end = Date().addingTimeInterval(seconds)
    while Date() < end && !done() { RunLoop.main.run(until: Date().addingTimeInterval(0.02)) }
}

/// The island's plate: square against the bezel, rounded below.
private func platePath(_ size: NSSize) -> CGPath {
    let r = IslandView.cornerRadius
    let path = CGMutablePath()
    path.move(to: CGPoint(x: 0, y: size.height))
    path.addLine(to: CGPoint(x: 0, y: r))
    path.addArc(tangent1End: .zero, tangent2End: CGPoint(x: r, y: 0), radius: r)
    path.addLine(to: CGPoint(x: size.width - r, y: 0))
    path.addArc(tangent1End: CGPoint(x: size.width, y: 0), tangent2End: CGPoint(x: size.width, y: r), radius: r)
    path.addLine(to: CGPoint(x: size.width, y: size.height))
    path.closeSubpath()
    return path
}

/// Renders the island's own layers to a PNG. The blur behind the plate needs a window server, so a
/// dark desk stands in for it inside the plate's outline and the corners stay transparent.
private func snapshot(_ view: NSView, scale: CGFloat, to url: URL) {
    view.layoutSubtreeIfNeeded()
    view.displayIfNeeded()
    let w = max(1, Int((view.bounds.width * scale).rounded()))
    let h = max(1, Int((view.bounds.height * scale).rounded()))
    guard let space = CGColorSpace(name: CGColorSpace.sRGB),
          let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: space,
                              bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { fail("snapshot context") }
    ctx.scaleBy(x: scale, y: scale)
    ctx.addPath(platePath(view.bounds.size))
    ctx.setFillColor(CGColor(srgbRed: 0.17, green: 0.18, blue: 0.21, alpha: 1))
    ctx.fillPath()
    view.layer?.render(in: ctx)
    guard let image = ctx.makeImage(),
          let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:]) else { fail("snapshot") }
    do { try png.write(to: url) } catch { fail("snapshot \(url.path): \(error.localizedDescription)") }
    print("Snapshot", url.path, "\(w)x\(h)")
}

/// Bounding box, in view points with a top-left origin, of everything the view's layer drew.
private func inkBounds(_ view: NSView) -> CGRect? {
    view.layoutSubtreeIfNeeded()
    view.displayIfNeeded()
    let w = Int(view.bounds.width.rounded()), h = Int(view.bounds.height.rounded())
    guard w > 0, h > 0, let space = CGColorSpace(name: CGColorSpace.sRGB),
          let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: space,
                              bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue),
          let layer = view.layer else { fail("ink context") }
    layer.render(in: ctx)
    guard let data = ctx.data else { fail("ink data") }
    let px = data.bindMemory(to: UInt8.self, capacity: w * h * 4)
    var minX = w, maxX = -1, minY = h, maxY = -1
    for y in 0..<h {
        for x in 0..<w where px[(y * w + x) * 4 + 3] > 20 {
            minX = min(minX, x); maxX = max(maxX, x)
            minY = min(minY, y); maxY = max(maxY, y)
        }
    }
    guard maxX >= 0 else { return nil }
    return CGRect(x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1)
}

/// The script must sit in a narrow centered column with every line whole and nothing cut off.
private func checkColumn(_ view: ScriptView, _ label: String) {
    guard let state = view.state, !view.lines.isEmpty else { fail("\(label): no script laid out") }
    let column = view.columnRect
    guard abs(column.midX - view.bounds.midX) <= 1 else { fail("\(label): column off center \(column) in \(view.bounds)") }
    guard column.minX >= ScriptView.padX - 0.5, column.maxX <= view.bounds.width - ScriptView.padX + 0.5 else {
        fail("\(label): column \(column) leaves the safe width of \(view.bounds.width)")
    }
    guard column.width <= view.fontSize * ScriptView.columnEms + 1 else { fail("\(label): column too wide \(column.width)") }
    guard column.maxY + 7 <= view.bounds.height + 0.5 else { fail("\(label): rows run past the bottom \(column) in \(view.bounds)") }
    var next = 0
    for line in view.lines {
        guard line.range.lowerBound == next, !line.range.isEmpty else { fail("\(label): lines skip words at \(next)") }
        guard line.width <= column.width + 0.5 else { fail("\(label): line wider than the column: \(state.words[line.range])") }
        next = line.range.upperBound
    }
    guard next == state.words.count else { fail("\(label): lines cover \(next) of \(state.words.count) words") }
    guard let ink = inkBounds(view) else { fail("\(label): nothing drawn") }
    guard ink.minX >= column.minX - 2, ink.maxX <= column.maxX + 2, ink.maxY < view.bounds.height else {
        fail("\(label): drawing \(ink) spills out of column \(column) in \(view.bounds)")
    }
    passed += 1
}

private func rows(_ view: ScriptView) -> String {
    guard let state = view.state else { return "" }
    return view.lines.map { state.words[$0.range].joined(separator: " ") }.joined(separator: " / ")
}

private func key(_ code: UInt16, _ chars: String, _ modifiers: NSEvent.ModifierFlags = [], in window: NSWindow) {
    guard let event = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: modifiers, timestamp: 0, windowNumber: window.windowNumber,
                                       context: nil, characters: chars, charactersIgnoringModifiers: chars, isARepeat: false, keyCode: code)
    else { fail("key event") }
    NSApp.sendEvent(event)
}

private func click(_ view: NSView) {
    guard let window = view.window else { fail("click outside a window") }
    let point = view.convert(NSPoint(x: view.bounds.midX, y: view.bounds.midY), to: nil)
    for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
        guard let event = NSEvent.mouseEvent(with: type, location: point, modifierFlags: [], timestamp: 0, windowNumber: window.windowNumber,
                                             context: nil, eventNumber: 0, clickCount: 1, pressure: 1) else { fail("mouse event") }
        NSApp.sendEvent(event)
    }
}

/// A real screen capture of a region, the way a recorder or a shared screen gets it.
/// `EYELINE_SHOTS=/some/dir` keeps the captures for a look.
private func captureScreen(_ rect: NSRect, _ name: String) -> CGImage? {
    guard let primary = NSScreen.screens.first else { return nil }
    let keep = ProcessInfo.processInfo.environment["EYELINE_SHOTS"]
    let url = URL(fileURLWithPath: keep ?? NSTemporaryDirectory()).appendingPathComponent("eyeline-\(name).png")
    defer { if keep == nil { try? FileManager.default.removeItem(at: url) } }
    let tool = Process()
    tool.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
    let top = primary.frame.maxY - rect.maxY
    tool.arguments = ["-x", "-R", "\(Int(rect.minX)),\(Int(top)),\(Int(rect.width)),\(Int(rect.height))", url.path]
    do { try tool.run() } catch { return nil }
    tool.waitUntilExit()
    // Read the bytes now. An image source decodes lazily, and the file is gone by then.
    guard tool.terminationStatus == 0, let data = try? Data(contentsOf: url),
          let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
    return CGImageSourceCreateImageAtIndex(source, 0, nil)
}

/// Mean per-channel difference between two captures, 0 to 255.
private func difference(_ a: CGImage, _ b: CGImage) -> Double {
    func bytes(_ image: CGImage) -> [UInt8] {
        var out = [UInt8](repeating: 0, count: image.width * image.height * 4)
        out.withUnsafeMutableBytes { buf in
            guard let space = CGColorSpace(name: CGColorSpace.sRGB),
                  let ctx = CGContext(data: buf.baseAddress, width: image.width, height: image.height, bitsPerComponent: 8,
                                      bytesPerRow: image.width * 4, space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return }
            ctx.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
        }
        return out
    }
    guard a.width == b.width, a.height == b.height else { return 255 }
    let x = bytes(a), y = bytes(b)
    var total = 0
    for i in 0..<x.count where i % 4 != 3 { total += abs(Int(x[i]) - Int(y[i])) }
    return Double(total) / Double(max(1, x.count / 4 * 3))
}

/// Recorded speech played in real time, in the buffers a microphone tap delivers. Stopping holds its place.
private final class FileAudio: AudioSource {
    var onSample: (CMSampleBuffer) -> Void = { _ in }
    var onState: (MicCapture.State) -> Void = { _ in }
    private(set) var isRunning = false
    private let url: URL
    private let lock = NSLock()
    private var run = 0
    private var position: AVAudioFramePosition = 0

    init(_ url: URL) { self.url = url }

    var isFinished: Bool {
        guard let file = try? AVAudioFile(forReading: url) else { return true }
        return lock.withLock { position } >= file.length
    }

    func start() {
        guard !isRunning else { return }
        isRunning = true
        let mine = lock.withLock { run += 1; return run }
        let sink = onSample
        onState(.running)
        Thread.detachNewThread { [self] in
            guard let file = try? AVAudioFile(forReading: url) else { return }
            file.framePosition = lock.withLock { position }
            let rate = file.processingFormat.sampleRate
            let began = ProcessInfo.processInfo.systemUptime
            var fed = 0
            while file.framePosition < file.length, lock.withLock({ run == mine }) {
                guard let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: 4800),
                      (try? file.read(into: buffer, frameCount: 4800)) != nil, buffer.frameLength > 0 else { break }
                fed += Int(buffer.frameLength)
                Thread.sleep(forTimeInterval: max(0, began + Double(fed) / rate - ProcessInfo.processInfo.systemUptime))
                if let sample = MicCapture.sampleBuffer(from: buffer, sampleTime: file.framePosition) { sink(sample) }
                lock.withLock { if run == mine { position = file.framePosition } }
            }
        }
    }

    func stop() {
        guard isRunning else { return }
        isRunning = false
        lock.withLock { run += 1 }
        onState(.idle)
    }
}

/// Real speech through the whole app: audio source, speech engine, aligner, island.
private func checkLive(_ app: App, speech: URL, phrase: String) {
    let prompter = app.prompter
    let audio = FileAudio(speech)
    prompter.mic = audio
    prompter.audioEnabled = true
    prompter.setScript(phrase)
    let total = prompter.aligner.words.count
    app.setIslandVisible(true)
    ok(audio.isRunning && prompter.isActive, "showing the island should start listening")

    wait(60) { prompter.aligner.nextWord >= total / 3 }
    ok(prompter.aligner.nextWord >= total / 3, "the script should follow real speech, at \(prompter.aligner.nextWord) of \(total)")
    let held = prompter.aligner.nextWord
    app.togglePause()
    ok(prompter.isPaused && !audio.isRunning, "Pause should close the audio source at once")
    wait(1.2)
    ok(prompter.aligner.nextWord == held, "nothing should move while paused, at \(prompter.aligner.nextWord), held \(held)")
    app.togglePause()
    ok(!prompter.isPaused && audio.isRunning, "Resume should open the audio source again")

    wait(40) { prompter.aligner.isComplete }
    ok(prompter.aligner.isComplete, "real speech should carry the script to its end, at \(prompter.aligner.nextWord) of \(total)")
    print("Live speech followed \(prompter.aligner.nextWord) of \(total) words through the app, across a pause")

    app.setIslandVisible(false)
    ok(!audio.isRunning && !prompter.isActive, "Hide should stop listening")
    prompter.audioEnabled = false
}

/// Opens the real microphone for a moment. Runs only where access is already granted, and never asks for it.
private func checkMic() {
    guard MicCapture.isAuthorized else {
        print("UNVERIFIED microphone access is not granted to this process (status \(AVCaptureDevice.authorizationStatus(for: .audio).rawValue)), so live capture was not run")
        return
    }
    let mic = MicCapture()
    let lock = NSLock()
    var buffers = 0, frames = 0, rate = 0.0, channels = 0
    mic.onSample = { sample in
        let format = sample.formatDescription.map { AVAudioFormat(cmAudioFormatDescription: $0) }
        lock.withLock {
            buffers += 1
            frames += sample.numSamples
            rate = format?.sampleRate ?? 0
            channels = Int(format?.channelCount ?? 0)
        }
    }
    mic.start()
    wait(2.0)
    if mic.state == .noInput {
        print("UNVERIFIED this Mac has no microphone, so live capture was not run")
        return
    }
    let heard = lock.withLock { (buffers, frames, rate, channels) }
    ok(mic.state == .running && heard.0 > 0 && abs(Double(heard.1) - 2 * heard.2) < heard.2, "the microphone should deliver audio: \(mic.state), \(heard)")
    print("Microphone: \(heard.0) buffers, \(heard.1) frames in 2 s at \(Int(heard.2)) Hz, \(heard.3) ch, about \(heard.1 / max(1, heard.0)) frames a buffer")
    mic.stop()
    let stopped = lock.withLock { buffers }
    wait(0.6)
    ok(mic.state == .idle && lock.withLock { buffers } == stopped, "stop should close the microphone at once")
    mic.start()
    wait(1.0)
    ok(mic.state == .running && lock.withLock { buffers } > stopped, "the microphone should open again after a pause")
    mic.stop()
}

func runCheck(_ app: App) {
    // Not `DispatchQueue.main.async`: the main queue does not drain while one of its own blocks is
    // still running, and the speech engine reports on it.
    if CommandLine.arguments.contains("--check-mic") {
        RunLoop.main.perform {
            checkMic()
            print("mic: \(passed) passed, 0 failed")
            exit(0)
        }
        return
    }
    let arguments = CommandLine.arguments
    guard let flag = arguments.firstIndex(of: "--check-island"), arguments.count > flag + 1 else {
        print("usage: --check-island <out.png> [--speech <wav> <phrase>] | --check-mic")
        exit(2)
    }
    var live: (URL, String)?
    if let speech = arguments.firstIndex(of: "--speech"), arguments.count > speech + 2 {
        live = (URL(fileURLWithPath: arguments[speech + 1]), arguments[speech + 2])
    }
    // The check wipes its settings. It must never run under the app's own bundle ID.
    guard Bundle.main.bundleIdentifier == checkBundleID else {
        print("FAIL the check binary must carry the bundle ID \(checkBundleID)")
        exit(1)
    }
    let out = URL(fileURLWithPath: arguments[flag + 1])
    appInFront = NSWorkspace.shared.frontmostApplication
    // Only the check's own key events count (they carry timestamp 0). A stray real keystroke
    // while the check has the keyboard would otherwise land in the script.
    NSEvent.addLocalMonitorForEvents(matching: [.keyDown, .keyUp]) { $0.timestamp == 0 ? $0 : nil }
    UserDefaults.standard.removePersistentDomain(forName: checkBundleID)
    RunLoop.main.perform {
        check(app, out)
        if let live { checkLive(app, speech: live.0, phrase: live.1) }
        handBackFocus()
        UserDefaults.standard.removePersistentDomain(forName: checkBundleID)
        print("island: \(passed) passed, 0 failed")
        exit(0)
    }
}

private func check(_ app: App, _ out: URL) {
    let prompter = app.prompter, island = app.island, panel = island.panel, view = prompter.view, settings = app.settings
    island.animates = false
    prompter.setScript(AppSettings.sampleScript)
    app.setTextSize(.medium)

    // MARK: Menu bar

    ok(NSApp.activationPolicy() == .accessory && Bundle.main.object(forInfoDictionaryKey: "LSUIElement") as? Bool == true,
       "Eyeline should be a menu-bar app with no Dock icon")
    ok(Bundle.main.object(forInfoDictionaryKey: "NSCameraUsageDescription") == nil, "Eyeline must not ask for the camera")
    guard let button = app.statusItem.button, let menu = app.statusItem.menu else { fail("no menu-bar item") }
    ok(button.image?.isTemplate == true, "the menu-bar icon should be a template image")
    func titles() -> [String] {
        app.menuNeedsUpdate(menu)
        menu.update()
        return menu.items.filter { !$0.isHidden && !$0.isSeparatorItem }.map(\.title)
    }
    func item(_ title: String) -> NSMenuItem {
        guard let item = menu.item(withTitle: title) else { fail("no menu item \(title)") }
        return item
    }
    let commands = ["Pause Listening", "Restart Script", "Edit Script…", "Paste & Start", "Text Size", "Engine", "Speech Language", "Recenter Island", "Quit Eyeline"]
    ok(titles() == ["Show Teleprompter"] + commands, "menu before the island is up: \(titles())")
    ok(!item("Pause Listening").isEnabled && !item("Recenter Island").isEnabled, "Pause and Recenter need the island")
    ok(item("Edit Script…").keyEquivalent == "e" && item("Restart Script").keyEquivalent == "r" && item("Quit Eyeline").keyEquivalent == "q"
        && item("Paste & Start").keyEquivalent == "v" && item("Paste & Start").keyEquivalentModifierMask == [.command, .option], "menu shortcuts")
    ok(item("Text Size").submenu?.items.map(\.title) == ["Small", "Medium", "Large"], "Text Size submenu")
    ok(item("Engine").submenu?.items.map(\.title) == ["Parakeet On-Device", "Apple Speech"], "Engine submenu")
    ok(item("Speech Language").submenu?.items.first?.title == "English (US)", "Speech Language submenu")
    ok(NSApp.mainMenu?.items.compactMap { $0.submenu?.title } == ["Eyeline", "Edit"], "main menu should be Eyeline and Edit")

    // MARK: Island on launch

    app.setIslandVisible(settings.islandVisible)
    wait(0.3)
    ok(panel.isVisible && prompter.isActive && settings.islandVisible, "the island should be up on first launch")
    ok(panel.sharingType == .none, "the island must be invisible to screen capture")
    ok(panel.level == .statusBar && panel.collectionBehavior.contains([.canJoinAllSpaces, .fullScreenAuxiliary]) && panel.styleMask.contains(.nonactivatingPanel),
       "the island must float over every app and space without activating Eyeline")
    ok(!panel.isKeyWindow, "the island took the keyboard on its own")
    ok(titles().first == "Hide Teleprompter" && item("Pause Listening").isEnabled && !button.appearsDisabled, "menu with the island up")
    guard let screen = island.screen else { fail("no screen") }

    func place(_ label: String) {
        let frame = panel.frame
        let size = ScriptView.islandSize(textSize: view.textSize, topInset: screen.safeAreaInsets.top)
        let height = size.height + (island.isExpanded ? IslandView.controlsHeight : 0)
        guard abs(frame.maxY - screen.frame.maxY) <= 0.5 else { fail("\(label): not flush with the top edge, \(frame) on \(screen.frame)") }
        guard abs(frame.width - size.width) <= 0.5, abs(frame.height - height) <= 0.5 else { fail("\(label): size \(frame.size), want \(size.width)x\(height)") }
        guard frame.minX >= screen.frame.minX - 0.5, frame.maxX <= screen.frame.maxX + 0.5 else { fail("\(label): off screen \(frame)") }
        guard abs(frame.midX - (screen.frame.midX + island.offsetX)) <= 1 else { fail("\(label): midX \(frame.midX), offset \(island.offsetX)") }
        island.view.layoutSubtreeIfNeeded()
        guard abs(view.frame.width - frame.width) < 0.5, abs(view.frame.maxY - island.view.bounds.maxY) < 0.5 else {
            fail("\(label): script area \(view.frame) in \(island.view.bounds)")
        }
        passed += 1
    }
    ok(island.offsetX == 0 && abs(panel.frame.midX - screen.frame.midX) <= 0.5, "the island should start top-center")
    place("launch")
    print("Island", panel.frame, "on", screen.frame, "menu bar", screen.frame.maxY - screen.visibleFrame.maxY, "notch", screen.safeAreaInsets.top)

    // MARK: Following the voice

    checkColumn(view, "start")
    prompter.handle(.volatile("Hi this is Eyeline the script follows my voice in short"))
    wait(0.7)
    ok(prompter.aligner.words[prompter.aligner.nextWord] == "lines" && view.lines[view.currentLine].range.contains(prompter.aligner.nextWord),
       "the script should follow to “lines”, at \(prompter.aligner.nextWord)")
    checkColumn(view, "following")
    print("Rows:", rows(view))
    snapshot(island.view, scale: 2, to: out)

    // MARK: Controls under the pointer

    ok(!island.isExpanded || panel.frame.contains(NSEvent.mouseLocation), "controls should start tucked away")
    island.view.onHover(true)
    wait(0.1)
    let controls = island.view.controls
    ok(island.isExpanded && !controls.isHidden && controls.alphaValue == 1, "the pointer over the island should open the controls")
    place("controls")
    var lastMaxX: CGFloat = 0
    for button in [island.view.pauseButton, island.view.restartButton, island.view.editButton, island.view.hideButton] {
        let frame = button.convert(button.bounds, to: island.view)
        ok(frame.minX >= lastMaxX && frame.minX >= 8 && frame.maxX <= island.view.bounds.width - 8 && frame.minY >= 3
            && frame.maxY <= island.view.bounds.height - view.frame.height + 0.5 && button.image != nil && button.target === app && button.action != nil,
           "island control \(button.toolTip ?? "") at \(frame)")
        lastMaxX = frame.maxX
    }
    checkColumn(view, "controls")

    let held = prompter.aligner.nextWord
    island.view.pauseButton.performClick(nil)
    prompter.handle(.volatile("Hi this is Eyeline the script follows my voice in short lines right under the camera"))
    wait(0.4)
    ok(prompter.isPaused && prompter.aligner.nextWord == held && view.status == "Paused" && island.view.pauseButton.toolTip == "Resume listening"
        && titles().contains("Resume Listening"), "Pause should hold word \(held), at \(prompter.aligner.nextWord)")
    island.view.pauseButton.performClick(nil)
    prompter.handle(.volatile("Hi this is Eyeline the script follows my voice in short lines right"))
    wait(0.4)
    ok(!prompter.isPaused && view.status == nil && prompter.aligner.words[prompter.aligner.nextWord] == "under", "Resume should follow again, at \(prompter.aligner.nextWord)")
    island.setExpanded(false)
    wait(0.1)
    place("collapsed")

    // MARK: Keyboard on the island

    let frontBefore = NSWorkspace.shared.frontmostApplication
    print("Before the click, app active:", NSApp.isActive, "front:", frontBefore?.localizedName ?? "none")
    click(island.view)
    wait(0.3)
    ok(panel.isKeyWindow && island.view.isFocused && panel.firstResponder === island.view, "a click on the script should give the island the keyboard")
    let frontAfter = NSWorkspace.shared.frontmostApplication
    print("After the click, app active:", NSApp.isActive, "front:", frontAfter?.localizedName ?? "none")
    ok(frontAfter?.processIdentifier == frontBefore?.processIdentifier, "a click on the island must not bring Eyeline forward")
    let left = String(UnicodeScalar(NSLeftArrowFunctionKey)!), right = String(UnicodeScalar(NSRightArrowFunctionKey)!)
    key(15, "r", in: panel)
    ok(prompter.aligner.nextWord == 0, "R should restart, at \(prompter.aligner.nextWord)")
    key(124, right, .function, in: panel)
    key(124, right, .function, in: panel)
    key(123, left, .function, in: panel)
    ok(prompter.aligner.nextWord == 1, "the arrows should step a word, at \(prompter.aligner.nextWord)")
    key(49, " ", in: panel)
    ok(prompter.isPaused, "Space should pause")
    key(49, " ", in: panel)
    ok(!prompter.isPaused, "Space should resume")
    key(24, "=", .command, in: panel)
    wait(0.1)
    ok(settings.textSize == .large && view.textSize == .large, "⌘+ should enlarge the text")
    place("large by key")
    key(27, "-", .command, in: panel)
    key(27, "-", .command, in: panel)
    wait(0.1)
    ok(settings.textSize == .small, "⌘− should shrink the text")
    key(24, "=", .command, in: panel)
    key(124, right, .function, in: panel)
    key(15, "r", .command, in: panel)
    ok(prompter.aligner.nextWord == 0 && settings.textSize == .medium, "⌘R should restart, at \(prompter.aligner.nextWord)")

    // MARK: Script editor on the island

    key(14, "e", .command, in: panel)
    wait(1.0) { app.scriptPopover?.contentViewController?.view.window?.isKeyWindow == true }
    guard app.scriptPopover?.isShown == true, let editorWindow = app.scriptPopover?.contentViewController?.view.window,
          let editor = editorWindow.firstResponder as? NSTextView else { fail("⌘E should open the script editor with the cursor in it") }
    ok(editorWindow.parent === panel && editorWindow.frame.maxY <= panel.frame.minY + 14 && editorWindow.sharingType == .none,
       "the editor should hang below the island and stay out of captures: \(editorWindow.frame)")
    ok(island.isExpanded, "the editor should hold the island's controls open")
    print("Editor key:", editorWindow.isKeyWindow, "app active:", NSApp.isActive, "front:", NSWorkspace.shared.frontmostApplication?.localizedName ?? "none")
    ok(NSApp.isActive && editorWindow.isKeyWindow, "the editor needs Eyeline in front to take typing")
    let original = editor.string
    editor.setSelectedRange(NSRange(location: 0, length: 0))
    key(7, "x", in: editorWindow)
    wait(0.2)
    ok(editor.string == "x" + original && prompter.script == editor.string && view.state?.words.first == "xHi,", "typing should update the island as you type: \(prompter.script.prefix(12))")
    key(49, " ", in: editorWindow)
    wait(0.1)
    ok(editor.string == "x " + original && !prompter.isPaused, "Space in the editor is a space, not Pause")
    // ⌘A, ⌘Z and ⌘V all reach the text view through the Edit menu. An accessory app shows no menu bar until active, so prove the route.
    key(0, "a", .command, in: editorWindow)
    key(12, "q", in: editorWindow)
    wait(0.1)
    ok(editor.string == "q", "⌘A should select the whole script through the Edit menu: \(editor.string.prefix(12))")
    key(6, "z", .command, in: editorWindow)
    wait(0.1)
    // How much typing one undo takes back is the text view's business. The script coming back is the proof.
    ok(editor.string.hasSuffix(original) && prompter.script == editor.string, "⌘Z should undo through the Edit menu: \(editor.string.prefix(12))")
    ok(NSApp.mainMenu?.items.last?.submenu?.item(withTitle: "Paste")?.keyEquivalent == "v", "Paste needs its ⌘V in the Edit menu")
    key(36, "\r", .command, in: editorWindow)
    wait(1.0) { app.scriptPopover == nil }
    ok(app.scriptPopover == nil, "⌘↩ should close the editor")
    wait(0.6)
    print("After the editor closed, island key:", panel.isKeyWindow, "front:", NSWorkspace.shared.frontmostApplication?.localizedName ?? "none")
    ok(!panel.isKeyWindow && !NSApp.isActive, "closing the editor should give the keyboard back, not leave it on the island")

    // Esc lets go of the keyboard without a click elsewhere.
    click(island.view)
    wait(0.3)
    ok(panel.isKeyWindow, "a second click should focus the island again")
    key(53, "\u{1b}", in: panel)
    wait(0.5)
    ok(!panel.isKeyWindow && !island.view.isFocused, "Esc should give the keyboard back")

    app.startScript("Magnetic spotlight keeps my eyes locked on the lens.")
    wait(0.3)
    ok(prompter.aligner.nextWord == 0 && view.state?.words.first == "Magnetic" && settings.script.hasPrefix("Magnetic"), "Paste & Start should replace the script and start at word one")

    // MARK: Hide and show

    island.setExpanded(true)
    island.view.hideButton.performClick(nil)
    wait(0.3)
    ok(!panel.isVisible && !prompter.isActive && !settings.islandVisible && button.appearsDisabled && titles().first == "Show Teleprompter",
       "Hide should put the island away and stop listening")
    app.editScript()
    wait(1.0) { app.scriptPopover?.contentViewController?.view.window?.isKeyWindow == true }
    guard let barEditor = app.scriptPopover?.contentViewController?.view.window, barEditor.firstResponder is NSTextView else {
        fail("with the island hidden the editor should open from the menu bar")
    }
    ok(!panel.isVisible && barEditor.parent === button.window && barEditor.sharingType == .none, "the menu-bar editor should hang from the icon and stay out of captures")
    app.startScript(AppSettings.sampleScript)
    wait(0.8) { app.scriptPopover == nil }
    ok(app.scriptPopover == nil && panel.isVisible && prompter.isActive && settings.islandVisible && prompter.aligner.nextWord == 0,
       "Paste & Start should close the editor and bring the island back")
    handBackFocus()
    place("shown again")

    // MARK: Sideways for an off-center camera

    island.setOffset(180)
    place("+180")
    island.setOffset(-100_000)
    place("far left")
    island.setOffset(100_000)
    place("far right")
    island.setOffset(6)
    ok(island.offsetX == 0, "the island should snap back to center")
    island.view.onDragStart()
    island.view.onDrag(-140)
    island.view.onDragEnd()
    place("dragged")
    ok(island.offsetX == -140 && settings.islandOffsetX == -140, "a drag should be remembered, offset \(settings.islandOffsetX)")
    island.view.onRecenter()
    ok(island.offsetX == 0 && settings.islandOffsetX == 0, "a double-click should recenter")

    // MARK: Text sizes

    for size in TextSize.allCases {
        app.setTextSize(size)
        wait(0.1)
        place(size.rawValue)
        checkColumn(view, size.rawValue)
        print("\(size.label) \(Int(panel.frame.width))x\(Int(panel.frame.height)):", rows(view))
        prompter.setScript("Internationalization and telecommunications infrastructure, supercalifragilisticexpialidocious-pseudopseudohypoparathyroidism.")
        checkColumn(view, "\(size.rawValue) long words")
        prompter.setScript(AppSettings.sampleScript)
    }
    app.setTextSize(.medium)

    // MARK: Done and empty

    prompter.handle(.final(AppSettings.sampleScript))
    wait(0.6)
    ok(prompter.aligner.isComplete, "the script should finish")
    prompter.setScript("")
    wait(0.1)
    _ = titles()
    ok(view.status == "Add a script" && !item("Restart Script").isEnabled, "an empty script should say so: \(view.status ?? "nil")")
    prompter.setScript(AppSettings.sampleScript)
    prompter.handle(.volatile("Hi this is Eyeline the script follows my voice"))
    wait(0.5)

    // MARK: Screen capture

    // Ground truth: a real capture sees the desktop, and sees the island only when sharing is allowed.
    let region = panel.frame
    let hidden = captureScreen(region, "capture-private")
    panel.sharingType = .readOnly
    wait(0.4)
    let shared = captureScreen(region, "capture-shareable")
    panel.orderOut(nil)
    wait(0.4)
    let bare = captureScreen(region, "capture-bare")
    panel.sharingType = .none
    panel.orderFrontRegardless()
    wait(0.2)
    if let hidden, let shared, let bare {
        // Whatever is on the desktop keeps changing under the captures, so compare against the capture that does show the island.
        let seen = difference(bare, shared), apart = difference(hidden, shared)
        print(String(format: "Screen capture: the island changes %.1f of 255 when shareable; with sharing off the capture is %.1f away from that", seen, apart))
        if seen < 3 {
            print("UNVERIFIED screen capture cannot see this app's windows here, so capture privacy was not proven")
        } else {
            ok(apart >= seen * 0.6, "the island shows up in a screen capture with sharingType none")
            print("The island is absent from a real screen capture")
        }
    } else {
        print("UNVERIFIED screen capture is unavailable, so capture privacy was not proven")
    }

    app.setIslandVisible(false)
    ok(!panel.isVisible && !prompter.isActive, "the island should go away at the end")
}
