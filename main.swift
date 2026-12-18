import AppKit

/// A menu-bar app with one window: the island under the camera.
final class App: NSObject, NSApplicationDelegate, NSMenuDelegate, NSMenuItemValidation, NSPopoverDelegate {
    let settings = AppSettings()
    let prompter: Prompter
    let island: IslandController
    private(set) var statusItem: NSStatusItem!
    private(set) var scriptPopover: NSPopover?
    private var editorOnIsland = false
    /// Whoever had the keyboard before the script editor took it.
    private var appBeforeEditor: NSRunningApplication?

    /// Menu items that only show while microphone access is off.
    private static let microphoneTag = 1

    override init() {
        prompter = Prompter(settings: settings)
        island = IslandController(textView: prompter.view)
        super.init()
    }

    func applicationDidFinishLaunching(_ note: Notification) {
        let view = island.view
        for (button, action) in [(view.pauseButton, #selector(togglePause)), (view.restartButton, #selector(restartScript)),
                                 (view.editButton, #selector(editScript)), (view.hideButton, #selector(toggleIsland))] {
            button.target = self
            button.action = action
        }
        view.onKey = { [weak self] in self?.islandKey($0) ?? false }
        view.onCommandKey = { [weak self] in self?.islandCommandKey($0) ?? false }
        island.onOffsetChange = { [weak self] in self?.settings.islandOffsetX = Double($0) }
        island.holdsExpanded = { [weak self] in self?.editorOnIsland == true && self?.scriptPopover?.isShown == true }
        prompter.onChange = { [weak self] in
            guard let self else { return }
            self.island.setPaused(self.prompter.isPaused)
        }

        // An accessory app shows no menu bar of its own until it is active, but the Edit menu
        // is what makes ⌘V, ⌘Z and ⌘A work in the script editor.
        let mainMenu = NSMenu()
        mainMenu.addItem(withTitle: "", action: nil, keyEquivalent: "").submenu = makeMenu(title: "Eyeline", about: true)
        let editMenu = NSMenu(title: "Edit")
        editMenu.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        editMenu.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "Z")
        editMenu.addItem(.separator())
        editMenu.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        mainMenu.addItem(withTitle: "", action: nil, keyEquivalent: "").submenu = editMenu
        NSApp.mainMenu = mainMenu

        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        statusItem.autosaveName = "Eyeline"
        statusItem.menu = makeMenu(title: "Eyeline", about: false)
        if let button = statusItem.button {
            let image = NSImage(systemSymbolName: "text.aligncenter", accessibilityDescription: "Eyeline")?
                .withSymbolConfiguration(.init(pointSize: 14, weight: .medium))
            image?.isTemplate = true
            button.image = image
            button.toolTip = "Eyeline"
        }

        #if CHECK
        prompter.audioEnabled = false
        runCheck(self)
        #else
        setIslandVisible(settings.islandVisible)
        #endif
    }

    // MARK: Menus

    /// The same commands hang from the menu-bar icon and from the app menu, which carries their shortcuts.
    private func makeMenu(title: String, about: Bool) -> NSMenu {
        let menu = NSMenu(title: title)
        menu.delegate = self
        @discardableResult
        func add(_ title: String, _ action: Selector, key: String = "", modifiers: NSEvent.ModifierFlags = .command, to target: NSMenu? = nil) -> NSMenuItem {
            let item = (target ?? menu).addItem(withTitle: title, action: action, keyEquivalent: key)
            item.keyEquivalentModifierMask = modifiers
            item.target = self
            return item
        }
        func submenu(_ title: String) -> NSMenu {
            let sub = NSMenu(title: title)
            menu.addItem(withTitle: title, action: nil, keyEquivalent: "").submenu = sub
            return sub
        }

        if about {
            menu.addItem(withTitle: "About Eyeline", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
            menu.addItem(.separator())
        }
        add("Microphone Access Is Off…", #selector(openMicrophoneSettings)).tag = Self.microphoneTag
        let rule = NSMenuItem.separator()
        rule.tag = Self.microphoneTag
        menu.addItem(rule)

        add("Hide Teleprompter", #selector(toggleIsland))
        add("Pause Listening", #selector(togglePause))
        add("Restart Script", #selector(restartScript), key: "r")
        menu.addItem(.separator())
        add("Edit Script…", #selector(editScript), key: "e")
        add("Paste & Start", #selector(pasteAndStart), key: "v", modifiers: [.command, .option])
        menu.addItem(.separator())

        let sizes = submenu("Text Size")
        for size in TextSize.allCases {
            add(size.label, #selector(pickTextSize(_:)), to: sizes).representedObject = size.rawValue
        }
        let engines = submenu("Engine")
        for kind in SpeechEngineKind.allCases {
            add(kind.label, #selector(pickEngine(_:)), to: engines).representedObject = kind.rawValue
        }
        let languages = submenu("Speech Language")
        for locale in AppSettings.speechLocales {
            add(locale.name, #selector(pickLocale(_:)), to: languages).representedObject = locale.id
        }
        add("Recenter Island", #selector(recenterIsland))
        menu.addItem(.separator())
        menu.addItem(withTitle: "Quit Eyeline", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        return menu
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        let denied = prompter.micState == .denied
        for item in menu.items where item.tag == Self.microphoneTag { item.isHidden = !denied }
    }

    func validateMenuItem(_ item: NSMenuItem) -> Bool {
        switch item.action {
        case #selector(toggleIsland)?:
            item.title = island.isVisible ? "Hide Teleprompter" : "Show Teleprompter"
        case #selector(togglePause)?:
            item.title = prompter.isPaused ? "Resume Listening" : "Pause Listening"
            return island.isVisible
        case #selector(restartScript)?:
            return !prompter.aligner.isEmpty
        case #selector(recenterIsland)?:
            return island.isVisible
        case #selector(pickTextSize(_:))?:
            item.state = item.representedObject as? String == settings.textSize.rawValue ? .on : .off
        case #selector(pickEngine(_:))?:
            item.state = item.representedObject as? String == settings.speechEngine.rawValue ? .on : .off
        case #selector(pickLocale(_:))?:
            item.state = item.representedObject as? String == settings.speechLocale ? .on : .off
            // Parakeet v2 is one English model for every accent. The language only steers Apple Speech.
            return settings.speechEngine == .apple
        default: break
        }
        return true
    }

    // MARK: Island

    func setIslandVisible(_ visible: Bool) {
        settings.islandVisible = visible
        if visible {
            if !island.isVisible {
                island.show(on: IslandController.screen(settings.islandDisplayID), offsetX: CGFloat(settings.islandOffsetX))
            }
            prompter.start()
            island.setPaused(prompter.isPaused)
        } else {
            if editorOnIsland { scriptPopover?.performClose(nil) }
            island.hide()
            prompter.stop()
        }
        // The icon dims while the teleprompter is put away.
        statusItem.button?.appearsDisabled = !visible
    }

    @objc func toggleIsland() { setIslandVisible(!island.isVisible) }

    @objc func togglePause() { prompter.setPaused(!prompter.isPaused) }

    @objc func restartScript() { prompter.resetScript() }

    /// Centers the island on the display under the pointer, which is the one whose menu bar was just clicked.
    @objc func recenterIsland() {
        let screen = NSScreen.screens.first { $0.frame.contains(NSEvent.mouseLocation) } ?? island.screen
        settings.islandDisplayID = screen.flatMap(IslandController.displayID(of:)) ?? 0
        settings.islandOffsetX = 0
        island.show(on: screen, offsetX: 0)
    }

    func setTextSize(_ size: TextSize) {
        prompter.setTextSize(size)
        if island.isVisible { island.relayout() }
    }

    @objc private func pickTextSize(_ item: NSMenuItem) {
        guard let size = (item.representedObject as? String).flatMap(TextSize.init(rawValue:)) else { return }
        setTextSize(size)
    }

    @objc private func pickEngine(_ item: NSMenuItem) {
        guard let kind = (item.representedObject as? String).flatMap(SpeechEngineKind.init(rawValue:)),
              kind != settings.speechEngine else { return }
        settings.speechEngine = kind
        // Choosing Apple Speech while the Parakeet model is still coming down stops the download.
        if kind == .apple { SpeechModelManager.shared.cancelDownload() }
        prompter.restartEngine()
    }

    @objc private func pickLocale(_ item: NSMenuItem) {
        guard let id = item.representedObject as? String, id != settings.speechLocale else { return }
        settings.speechLocale = id
        prompter.restartEngine()
    }

    @objc private func openMicrophoneSettings() {
        guard let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone") else { return }
        NSWorkspace.shared.open(url)
    }

    // MARK: Keyboard

    /// Plain keys reach the island after a click on the script.
    func islandKey(_ event: NSEvent) -> Bool {
        guard event.modifierFlags.intersection([.command, .control, .option]).isEmpty else { return false }
        switch event.keyCode {
        case 15: prompter.resetScript()     // R
        case 49: togglePause()              // Space
        case 53: NSApp.deactivate()         // Esc hands the keyboard back to the app in front
        case 123: prompter.step(-1)         // ←
        case 124: prompter.step(1)          // →
        default: return false
        }
        return true
    }

    func islandCommandKey(_ event: NSEvent) -> Bool {
        if event.modifierFlags.intersection([.command, .control, .option]) == .command {
            switch event.charactersIgnoringModifiers {
            case "=", "+":
                setTextSize(settings.textSize.larger)
                return true
            case "-":
                setTextSize(settings.textSize.smaller)
                return true
            default: break
            }
        }
        // The island can hold the keyboard while another app is in front, so the menu's shortcuts are asked directly.
        return NSApp.mainMenu?.performKeyEquivalent(with: event) ?? false
    }

    // MARK: Script

    @objc func editScript() {
        if let popover = scriptPopover, popover.isShown {
            popover.performClose(nil)
            return
        }
        let editor = ScriptEditorViewController(
            text: prompter.script,
            onChange: { [weak self] in self?.prompter.setScript($0) },
            onRestart: { [weak self] in self?.prompter.resetScript() },
            onPasteAndStart: { [weak self] in self?.pasteAndStart() }
        )
        let popover = NSPopover()
        popover.behavior = .transient
        popover.contentViewController = editor
        popover.delegate = self
        editor.onDone = { [weak popover] in popover?.performClose(nil) }
        scriptPopover = popover

        // Typing needs Eyeline in front. This is the one command that brings it there.
        let front = NSWorkspace.shared.frontmostApplication
        appBeforeEditor = front?.processIdentifier == ProcessInfo.processInfo.processIdentifier ? nil : front
        NSApp.activate(ignoringOtherApps: true)

        if island.isVisible {
            editorOnIsland = true
            island.setExpanded(true)
            island.view.layoutSubtreeIfNeeded()
            popover.appearance = NSAppearance(named: .darkAqua)
            let anchor = island.view.editButton
            popover.show(relativeTo: anchor.bounds, of: anchor, preferredEdge: .minY)
        } else if let button = statusItem.button {
            editorOnIsland = false
            popover.show(relativeTo: button.bounds, of: button, preferredEdge: .minY)
        }
        // The script is as private as the island it belongs to.
        editor.view.window?.sharingType = .none
        editor.view.window?.makeKey()
    }

    func popoverDidClose(_ notification: Notification) {
        guard (notification.object as? NSPopover) === scriptPopover else { return }
        scriptPopover = nil
        if editorOnIsland {
            editorOnIsland = false
            island.scheduleCollapse()
        }
        // Done or Esc leaves Eyeline in front with nothing to type in, and the island would catch
        // the next keys. Give the keyboard back to the app that had it.
        if NSApp.isActive {
            if let previous = appBeforeEditor, !previous.isTerminated {
                NSApp.yieldActivation(to: previous)
                previous.activate(from: .current, options: [])
            }
            NSApp.deactivate()
        }
        appBeforeEditor = nil
    }

    @objc func pasteAndStart() {
        guard let text = NSPasteboard.general.string(forType: .string),
              !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            NSSound.beep()
            return
        }
        startScript(text)
    }

    /// Replaces the script and starts from its first word, with the island up and listening.
    func startScript(_ text: String) {
        prompter.setScript(text)
        prompter.resetScript()
        scriptPopover?.performClose(nil)
        if !island.isVisible { setIslandVisible(true) }
    }

    // MARK: App

    /// Opening Eyeline again while it runs brings the teleprompter back.
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        if !island.isVisible { setIslandVisible(true) }
        return false
    }

    func applicationWillTerminate(_ note: Notification) {
        prompter.stop()
        // The decoder is freed on its own queue. Leaving before that finishes crashes on the way out.
        _ = SpeechEngine.teardown.wait(timeout: .now() + 4)
    }
}

if CommandLine.arguments.contains("--version") {
    print("Eyeline", Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "dev")
    exit(0)
}

let app = NSApplication.shared
let delegate = App()
app.setActivationPolicy(.accessory)
app.delegate = delegate
app.run()
