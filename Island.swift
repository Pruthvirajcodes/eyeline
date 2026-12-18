import AppKit

/// Borderless panel that hangs from the top edge of the screen, right under the camera.
/// It floats over every window and never shows up in screen sharing or recordings.
/// It takes the keyboard only after a click on the script, and never brings the app forward.
final class IslandPanel: NSPanel {
    init() {
        super.init(contentRect: NSRect(x: 0, y: 0, width: 348, height: 96), styleMask: [.borderless, .nonactivatingPanel],
                   backing: .buffered, defer: false)
        isFloatingPanel = true
        // Above the menu bar, so the first row sits as close to the lens as the display allows.
        level = .statusBar
        sharingType = .none
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        isOpaque = false
        backgroundColor = .clear
        hasShadow = true
        hidesOnDeactivate = false
        becomesKeyOnlyIfNeeded = true
        isMovable = false
        isReleasedWhenClosed = false
        animationBehavior = .none
        appearance = NSAppearance(named: .darkAqua)
        setAccessibilityLabel("Teleprompter")
    }

    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }
}

/// Small symbol button that brightens under the pointer.
final class IslandButton: NSButton {
    private var hovering = false { didSet { refresh() } }
    private var tracking: NSTrackingArea?

    init(symbol: String, label: String) {
        super.init(frame: NSRect(x: 0, y: 0, width: 30, height: 22))
        isBordered = false
        title = ""
        focusRingType = .none
        wantsLayer = true
        layer?.cornerRadius = 6
        layer?.cornerCurve = .continuous
        setSymbol(symbol, label: label)
    }
    required init?(coder: NSCoder) { fatalError() }

    func setSymbol(_ symbol: String, label: String) {
        image = NSImage(systemSymbolName: symbol, accessibilityDescription: label)?
            .withSymbolConfiguration(.init(pointSize: 12, weight: .semibold))
        toolTip = label
        setAccessibilityLabel(label)
        refresh()
    }

    private func refresh() {
        contentTintColor = NSColor.white.withAlphaComponent(hovering ? 1 : 0.7)
        layer?.backgroundColor = NSColor.white.withAlphaComponent(hovering ? 0.14 : 0).cgColor
    }

    // The panel never takes focus, so the first click has to count.
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        if let tracking { removeTrackingArea(tracking) }
        let area = NSTrackingArea(rect: bounds, options: [.mouseEnteredAndExited, .activeAlways], owner: self)
        addTrackingArea(area)
        tracking = area
    }

    override func mouseEntered(with event: NSEvent) { hovering = true }
    override func mouseExited(with event: NSEvent) { hovering = false }
}

/// The island's content: dark frosted plate, the script, and controls that appear under the pointer.
final class IslandView: NSView {
    static let controlsHeight: CGFloat = 30
    static let cornerRadius: CGFloat = 16

    let textView: ScriptView
    let pauseButton = IslandButton(symbol: "pause.fill", label: "Pause listening")
    let restartButton = IslandButton(symbol: "arrow.counterclockwise", label: "Restart from the first word")
    let editButton = IslandButton(symbol: "doc.text", label: "Edit script")
    let hideButton = IslandButton(symbol: "xmark", label: "Hide the teleprompter")
    let controls = NSView()
    /// Height of the script area. The controls live below it.
    var textHeight: CGFloat = 96 { didSet { needsLayout = true } }

    var onHover: (Bool) -> Void = { _ in }
    var onDragStart: () -> Void = {}
    var onDrag: (CGFloat) -> Void = { _ in }
    var onDragEnd: () -> Void = {}
    var onRecenter: () -> Void = {}
    /// Plain keys while the island has the keyboard. Returns false to pass the key on.
    var onKey: (NSEvent) -> Bool = { _ in false }
    /// Command shortcuts while the island has the keyboard.
    var onCommandKey: (NSEvent) -> Bool = { _ in false }
    /// The island has the keyboard. Its edge brightens so that is visible.
    var isFocused = false {
        didSet { edge.strokeColor = NSColor.white.withAlphaComponent(isFocused ? 0.34 : 0.10).cgColor }
    }

    private let backdrop = NSVisualEffectView()
    private let tint = NSView()
    private let edge = CAShapeLayer()
    private var tracking: NSTrackingArea?
    private var dragOrigin: CGFloat?

    init(textView: ScriptView) {
        self.textView = textView
        super.init(frame: NSRect(x: 0, y: 0, width: 348, height: 96))
        wantsLayer = true

        backdrop.material = .hudWindow
        backdrop.blendingMode = .behindWindow
        backdrop.state = .active
        backdrop.maskImage = Self.plateMask()
        addSubview(backdrop)

        // Near-black over the blur: the plate reads as part of the bezel and white text holds on any desktop.
        tint.wantsLayer = true
        tint.layer?.backgroundColor = NSColor.black.withAlphaComponent(0.62).cgColor
        tint.layer?.cornerRadius = Self.cornerRadius
        tint.layer?.cornerCurve = .continuous
        tint.layer?.maskedCorners = [.layerMinXMinYCorner, .layerMaxXMinYCorner]
        addSubview(tint)

        edge.fillColor = nil
        edge.strokeColor = NSColor.white.withAlphaComponent(0.10).cgColor
        edge.lineWidth = 1
        tint.layer?.addSublayer(edge)

        addSubview(textView)

        controls.alphaValue = 0
        controls.isHidden = true
        for button in [pauseButton, restartButton, editButton, hideButton] { controls.addSubview(button) }
        addSubview(controls)
    }
    required init?(coder: NSCoder) { fatalError() }

    /// Square against the bezel, rounded below. Stretches with the panel.
    private static func plateMask() -> NSImage {
        let r = cornerRadius
        let side = 2 * r + 1
        let image = NSImage(size: NSSize(width: side, height: side), flipped: false) { rect in
            NSColor.black.setFill()
            NSBezierPath(rect: NSRect(x: 0, y: r, width: rect.width, height: rect.height - r)).fill()
            NSBezierPath(roundedRect: NSRect(x: 0, y: 0, width: rect.width, height: 2 * r), xRadius: r, yRadius: r).fill()
            return true
        }
        image.capInsets = NSEdgeInsets(top: 1, left: r, bottom: r, right: r)
        image.resizingMode = .stretch
        return image
    }

    override func layout() {
        super.layout()
        backdrop.frame = bounds
        tint.frame = bounds
        textView.frame = NSRect(x: 0, y: bounds.height - textHeight, width: bounds.width, height: textHeight)

        let pitch: CGFloat = 34
        let buttons = [pauseButton, restartButton, editButton, hideButton]
        let rowWidth = pitch * CGFloat(buttons.count - 1) + 30
        controls.frame = NSRect(x: ((bounds.width - rowWidth) * 0.5).rounded(), y: 6, width: rowWidth, height: 22)
        for (i, button) in buttons.enumerated() {
            button.frame = NSRect(x: CGFloat(i) * pitch, y: 0, width: 30, height: 22)
        }

        // Hairline down the sides and around the bottom. The top stays open against the bezel.
        let r = Self.cornerRadius
        let box = bounds.insetBy(dx: 0.5, dy: 0.5)
        let path = CGMutablePath()
        path.move(to: CGPoint(x: box.minX, y: bounds.maxY))
        path.addLine(to: CGPoint(x: box.minX, y: box.minY + r))
        path.addArc(tangent1End: CGPoint(x: box.minX, y: box.minY), tangent2End: CGPoint(x: box.minX + r, y: box.minY), radius: r)
        path.addLine(to: CGPoint(x: box.maxX - r, y: box.minY))
        path.addArc(tangent1End: CGPoint(x: box.maxX, y: box.minY), tangent2End: CGPoint(x: box.maxX, y: box.minY + r), radius: r)
        path.addLine(to: CGPoint(x: box.maxX, y: bounds.maxY))
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        edge.frame = bounds
        edge.path = path
        CATransaction.commit()
    }

    // MARK: Pointer

    // Everything but the buttons is one surface: it opens the controls and drags sideways.
    override func hitTest(_ point: NSPoint) -> NSView? {
        guard let hit = super.hitTest(point) else { return nil }
        return hit is IslandButton ? hit : self
    }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        if let tracking { removeTrackingArea(tracking) }
        let area = NSTrackingArea(rect: .zero, options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect], owner: self)
        addTrackingArea(area)
        tracking = area
    }

    override func mouseEntered(with event: NSEvent) { onHover(true) }
    override func mouseExited(with event: NSEvent) { onHover(false) }

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    // MARK: Keyboard

    // A click on the script hands the island the keyboard. Clicks on the buttons do not.
    override var acceptsFirstResponder: Bool { true }
    override var needsPanelToBecomeKey: Bool { true }

    override func keyDown(with event: NSEvent) {
        if !onKey(event) { super.keyDown(with: event) }
    }

    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        onCommandKey(event) || super.performKeyEquivalent(with: event)
    }

    // Drag sideways to line the script up with the camera. Double-click to center it again.
    override func mouseDown(with event: NSEvent) {
        window?.makeFirstResponder(self)
        if event.clickCount == 2 {
            dragOrigin = nil
            onRecenter()
            return
        }
        dragOrigin = NSEvent.mouseLocation.x
        onDragStart()
    }

    override func mouseDragged(with event: NSEvent) {
        guard let dragOrigin else { return }
        onDrag(NSEvent.mouseLocation.x - dragOrigin)
    }

    override func mouseUp(with event: NSEvent) {
        guard dragOrigin != nil else { return }
        dragOrigin = nil
        onDragEnd()
    }
}

/// Places the island at the top of a screen and opens its controls under the pointer.
final class IslandController {
    let panel = IslandPanel()
    let view: IslandView
    private(set) var isExpanded = false
    /// Points right of the screen's center, for a camera that sits off-center.
    private(set) var offsetX: CGFloat = 0
    /// Off in checks, which need frames to settle at once.
    var animates = true
    var onOffsetChange: (CGFloat) -> Void = { _ in }
    /// True while something hangs from the controls, like the script editor.
    var holdsExpanded: () -> Bool = { false }

    private(set) var displayID: CGDirectDisplayID?
    private var dragStartOffset: CGFloat = 0
    private var dragging = false
    private var collapse: DispatchWorkItem?
    private var observers: [NSObjectProtocol] = []

    init(textView: ScriptView) {
        view = IslandView(textView: textView)
        panel.contentView = view
        panel.initialFirstResponder = view
        view.onHover = { [weak self] inside in self?.hover(inside) }
        view.onDragStart = { [weak self] in
            guard let self else { return }
            self.dragging = true
            self.dragStartOffset = self.offsetX
        }
        view.onDrag = { [weak self] dx in
            guard let self else { return }
            self.setOffset(self.dragStartOffset + dx)
        }
        view.onDragEnd = { [weak self] in
            guard let self else { return }
            self.dragging = false
            self.onOffsetChange(self.offsetX)
        }
        view.onRecenter = { [weak self] in
            guard let self else { return }
            self.setOffset(0)
            self.onOffsetChange(0)
        }
        let center = NotificationCenter.default
        observers.append(center.addObserver(forName: NSApplication.didChangeScreenParametersNotification, object: nil, queue: .main) { [weak self] _ in
            guard let self, self.panel.isVisible else { return }
            self.relayout()
        })
        for name in [NSWindow.didBecomeKeyNotification, NSWindow.didResignKeyNotification] {
            observers.append(center.addObserver(forName: name, object: panel, queue: .main) { [weak self] _ in
                guard let self else { return }
                self.view.isFocused = self.panel.isKeyWindow
            })
        }
    }

    deinit {
        for observer in observers { NotificationCenter.default.removeObserver(observer) }
    }

    var isVisible: Bool { panel.isVisible }

    /// The screen the island hangs from: the one it was put on while that display is connected, else the primary display.
    var screen: NSScreen? {
        Self.screen(displayID) ?? NSScreen.screens.first
    }

    static func screen(_ id: CGDirectDisplayID?) -> NSScreen? {
        guard let id else { return nil }
        return NSScreen.screens.first { displayID(of: $0) == id }
    }

    static func displayID(of screen: NSScreen) -> CGDirectDisplayID? {
        (screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value
    }

    func show(on screen: NSScreen?, offsetX: CGFloat) {
        displayID = screen.flatMap(Self.displayID(of:))
        self.offsetX = offsetX
        isExpanded = false
        view.controls.isHidden = true
        view.controls.alphaValue = 0
        relayout()
        panel.orderFrontRegardless()
    }

    func hide() {
        collapse?.cancel()
        panel.orderOut(nil)
        isExpanded = false
    }

    func setPaused(_ paused: Bool) {
        view.pauseButton.setSymbol(paused ? "play.fill" : "pause.fill", label: paused ? "Resume listening" : "Pause listening")
    }

    /// Moves the island sideways, clamped to its screen. It snaps to center when it gets close.
    func setOffset(_ x: CGFloat) {
        let snapped = abs(x) < 10 ? 0 : x
        // Remember where the clamp leaves it, not where the pointer went.
        offsetX = screen.map { clamp(snapped, on: $0) } ?? snapped
        relayout()
    }

    private func clamp(_ offset: CGFloat, on screen: NSScreen) -> CGFloat {
        let width = ScriptView.islandSize(textSize: view.textView.textSize, topInset: 0).width
        let reach = max(0, (screen.frame.width - width) * 0.5)
        return min(max(offset, -reach), reach)
    }

    /// Flush with the top edge. A notch pushes the script down, not the plate.
    private func targetFrame() -> NSRect? {
        guard let screen else { return nil }
        let inset = screen.safeAreaInsets.top
        view.textView.topInset = inset
        let size = ScriptView.islandSize(textSize: view.textView.textSize, topInset: inset)
        view.textHeight = size.height
        let height = size.height + (isExpanded ? IslandView.controlsHeight : 0)
        let frame = screen.frame
        let x = (frame.midX - size.width * 0.5 + clamp(offsetX, on: screen)).rounded()
        return NSRect(x: x, y: frame.maxY - height, width: size.width, height: height)
    }

    func relayout(animated: Bool = false) {
        guard let frame = targetFrame() else { return }
        if animated && animates && panel.isVisible {
            NSAnimationContext.runAnimationGroup { ctx in
                ctx.duration = 0.18
                ctx.timingFunction = CAMediaTimingFunction(name: .easeOut)
                panel.animator().setFrame(frame, display: true)
            }
        } else {
            panel.setFrame(frame, display: true)
        }
        view.needsLayout = true
        panel.invalidateShadow()
    }

    func setExpanded(_ expanded: Bool) {
        collapse?.cancel()
        guard expanded != isExpanded else { return }
        isExpanded = expanded
        let controls = view.controls
        if expanded { controls.isHidden = false }
        relayout(animated: true)
        guard animates else {
            controls.alphaValue = expanded ? 1 : 0
            controls.isHidden = !expanded
            return
        }
        NSAnimationContext.runAnimationGroup { ctx in
            ctx.duration = expanded ? 0.2 : 0.12
            controls.animator().alphaValue = expanded ? 1 : 0
        } completionHandler: { [weak self] in
            guard let self, !self.isExpanded else { return }
            controls.isHidden = true
        }
    }

    private func hover(_ inside: Bool) {
        if inside {
            setExpanded(true)
        } else {
            scheduleCollapse()
        }
    }

    /// Closes the controls once the pointer has left and nothing hangs from them.
    func scheduleCollapse() {
        collapse?.cancel()
        let work = DispatchWorkItem { [weak self] in
            guard let self, self.isExpanded else { return }
            if self.dragging || self.holdsExpanded() || self.panel.frame.contains(NSEvent.mouseLocation) { return }
            self.setExpanded(false)
        }
        collapse = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35, execute: work)
    }
}
