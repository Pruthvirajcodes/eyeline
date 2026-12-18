import AppKit

/// Text view that supports ⌘↩ to finish editing while keeping Space and Return strictly for typing.
private final class ScriptTextView: NSTextView {
    var onCommandReturn: () -> Void = {}

    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        if event.modifierFlags.contains(.command), event.keyCode == 36 {
            onCommandReturn()
            return true
        }
        return super.performKeyEquivalent(with: event)
    }
}

/// Plain-text script editor shown in a popover. Edits save as you type and show in the island at once.
final class ScriptEditorViewController: NSViewController, NSTextViewDelegate {
    let textView: NSTextView = ScriptTextView()
    private let statsLabel = NSTextField(labelWithString: "")
    private let placeholderLabel = NSTextField(labelWithString: "Paste or type your script here…")
    private let clearButton = NSButton()
    private let restartButton = NSButton()
    private let initial: String
    private let onChange: (String) -> Void
    private let onRestart: () -> Void
    private let onPasteAndStart: () -> Void
    var onDone: () -> Void = {}

    init(
        text: String,
        onChange: @escaping (String) -> Void,
        onRestart: @escaping () -> Void,
        onPasteAndStart: @escaping () -> Void
    ) {
        initial = text
        self.onChange = onChange
        self.onRestart = onRestart
        self.onPasteAndStart = onPasteAndStart
        super.init(nibName: nil, bundle: nil)
    }
    required init?(coder: NSCoder) { fatalError() }

    override func loadView() {
        let root = NSView(frame: NSRect(x: 0, y: 0, width: 440, height: 292))

        let titleLabel = NSTextField(labelWithString: "Script")
        titleLabel.font = .systemFont(ofSize: 12, weight: .semibold)
        titleLabel.textColor = .labelColor
        titleLabel.translatesAutoresizingMaskIntoConstraints = false

        statsLabel.font = .monospacedDigitSystemFont(ofSize: 11.5, weight: .regular)
        statsLabel.textColor = .secondaryLabelColor
        statsLabel.alignment = .right
        statsLabel.translatesAutoresizingMaskIntoConstraints = false

        let topRule = makeRule()
        let bottomRule = makeRule()

        let scroll = NSScrollView()
        scroll.hasVerticalScroller = true
        scroll.borderType = .noBorder
        scroll.drawsBackground = false
        scroll.translatesAutoresizingMaskIntoConstraints = false

        let paragraph = NSMutableParagraphStyle()
        paragraph.lineSpacing = 4

        textView.isRichText = false
        textView.importsGraphics = false
        textView.allowsUndo = true
        textView.isAutomaticQuoteSubstitutionEnabled = false
        textView.isAutomaticDashSubstitutionEnabled = false
        textView.isAutomaticTextReplacementEnabled = false
        textView.font = .systemFont(ofSize: 14, weight: .regular)
        textView.textColor = .labelColor
        textView.defaultParagraphStyle = paragraph
        textView.typingAttributes = [
            .font: NSFont.systemFont(ofSize: 14, weight: .regular),
            .foregroundColor: NSColor.labelColor,
            .paragraphStyle: paragraph
        ]
        textView.textContainerInset = NSSize(width: 8, height: 10)
        textView.drawsBackground = false
        textView.isVerticallyResizable = true
        textView.autoresizingMask = [.width]
        textView.textContainer?.widthTracksTextView = true
        textView.string = initial
        textView.delegate = self
        textView.setAccessibilityLabel("Teleprompter script")
        if let stv = textView as? ScriptTextView {
            stv.onCommandReturn = { [weak self] in self?.onDone() }
        }
        scroll.documentView = textView

        placeholderLabel.font = .systemFont(ofSize: 14, weight: .regular)
        placeholderLabel.textColor = .tertiaryLabelColor
        placeholderLabel.translatesAutoresizingMaskIntoConstraints = false

        let pasteStart = NSButton(title: "Paste & Start", target: self, action: #selector(pasteAndStart))
        pasteStart.toolTip = "Replace the script with the clipboard and start from the first word (⌥⌘V)"
        pasteStart.bezelColor = .controlAccentColor

        clearButton.title = "Clear"
        clearButton.target = self
        clearButton.action = #selector(clearScript)
        clearButton.toolTip = "Clear script"

        restartButton.title = "Restart"
        restartButton.target = self
        restartButton.action = #selector(restart)
        restartButton.toolTip = "Start from the first word (⌘R)"

        let done = NSButton(title: "Done", target: self, action: #selector(done))
        done.keyEquivalent = "\u{1b}"
        done.toolTip = "Close the editor (Esc or ⌘↩)"

        for b in [pasteStart, clearButton, restartButton, done] {
            b.bezelStyle = .rounded
            b.controlSize = .small
            b.translatesAutoresizingMaskIntoConstraints = false
            root.addSubview(b)
        }
        for sub in [titleLabel, statsLabel, topRule, scroll, placeholderLabel, bottomRule] {
            root.addSubview(sub)
        }

        NSLayoutConstraint.activate([
            titleLabel.topAnchor.constraint(equalTo: root.topAnchor, constant: 11),
            titleLabel.leadingAnchor.constraint(equalTo: root.leadingAnchor, constant: 14),

            statsLabel.centerYAnchor.constraint(equalTo: titleLabel.centerYAnchor),
            statsLabel.trailingAnchor.constraint(equalTo: root.trailingAnchor, constant: -14),
            statsLabel.leadingAnchor.constraint(greaterThanOrEqualTo: titleLabel.trailingAnchor, constant: 12),

            topRule.topAnchor.constraint(equalTo: titleLabel.bottomAnchor, constant: 9),
            topRule.leadingAnchor.constraint(equalTo: root.leadingAnchor),
            topRule.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            topRule.heightAnchor.constraint(equalToConstant: 1),

            scroll.topAnchor.constraint(equalTo: topRule.bottomAnchor, constant: 2),
            scroll.leadingAnchor.constraint(equalTo: root.leadingAnchor, constant: 6),
            scroll.trailingAnchor.constraint(equalTo: root.trailingAnchor, constant: -6),
            scroll.bottomAnchor.constraint(equalTo: bottomRule.topAnchor, constant: -2),

            placeholderLabel.topAnchor.constraint(equalTo: scroll.topAnchor, constant: 10),
            placeholderLabel.leadingAnchor.constraint(equalTo: scroll.leadingAnchor, constant: 13),

            bottomRule.leadingAnchor.constraint(equalTo: root.leadingAnchor),
            bottomRule.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            bottomRule.bottomAnchor.constraint(equalTo: pasteStart.topAnchor, constant: -10),
            bottomRule.heightAnchor.constraint(equalToConstant: 1),

            pasteStart.leadingAnchor.constraint(equalTo: root.leadingAnchor, constant: 12),
            pasteStart.bottomAnchor.constraint(equalTo: root.bottomAnchor, constant: -10),

            clearButton.leadingAnchor.constraint(equalTo: pasteStart.trailingAnchor, constant: 6),
            clearButton.centerYAnchor.constraint(equalTo: pasteStart.centerYAnchor),

            restartButton.leadingAnchor.constraint(equalTo: clearButton.trailingAnchor, constant: 6),
            restartButton.centerYAnchor.constraint(equalTo: pasteStart.centerYAnchor),

            done.trailingAnchor.constraint(equalTo: root.trailingAnchor, constant: -12),
            done.centerYAnchor.constraint(equalTo: pasteStart.centerYAnchor),

            root.widthAnchor.constraint(equalToConstant: 440),
            root.heightAnchor.constraint(equalToConstant: 292)
        ])
        view = root
        refreshStats()
    }

    private func makeRule() -> NSView {
        let v = NSView()
        v.wantsLayer = true
        v.layer?.backgroundColor = NSColor.separatorColor.withAlphaComponent(0.35).cgColor
        v.translatesAutoresizingMaskIntoConstraints = false
        return v
    }

    override func viewDidAppear() {
        super.viewDidAppear()
        view.window?.makeFirstResponder(textView)
    }

    func setText(_ text: String) {
        textView.string = text
        refreshStats()
    }

    func textDidChange(_ notification: Notification) {
        refreshStats()
        onChange(textView.string)
    }

    private func refreshStats() {
        let words = SpeechText.displayWords(textView.string)
        let count = words.count
        placeholderLabel.isHidden = !textView.string.isEmpty
        clearButton.isEnabled = !textView.string.isEmpty
        restartButton.isEnabled = count > 0
        if count == 0 {
            statsLabel.stringValue = "Empty"
            return
        }
        // ~140 wpm natural on-camera speaking cadence.
        let seconds = max(1, Int((Double(count) / 140.0 * 60.0).rounded()))
        let duration: String
        if seconds < 60 {
            duration = "~\(seconds)s"
        } else {
            let mins = seconds / 60
            let rem = seconds % 60
            duration = rem == 0 ? "~\(mins)m" : "~\(mins)m \(rem)s"
        }
        statsLabel.stringValue = "\(count) \(count == 1 ? "word" : "words") · \(duration)"
    }

    @objc private func pasteAndStart() { onPasteAndStart() }

    @objc func clearScript() {
        textView.string = ""
        refreshStats()
        onChange("")
        view.window?.makeFirstResponder(textView)
    }

    @objc private func restart() { onRestart() }

    @objc private func done() { onDone() }
}
