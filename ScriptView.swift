import AppKit

/// Breaks a script into short lines at natural phrase boundaries, so each line reads in one
/// or two fixations and nothing dangles at a line end.
enum PhraseWrap {
    /// Words that belong with what follows. A line should not end on one.
    private static let binders: Set<String> = [
        "a", "an", "the", "of", "to", "in", "on", "at", "for", "with", "by", "from", "as", "and", "or", "but", "so", "if",
        "my", "your", "our", "their", "his", "her", "its", "this", "that", "these", "those", "is", "are", "was", "were",
        "be", "been", "am", "i'm", "it's", "you're", "we're", "i", "we", "you", "they", "he", "she", "it", "i'll", "we'll",
        "very", "really", "just", "not", "no", "than", "into", "onto", "over", "under", "about"
    ]
    /// Words that open a new phrase. A line may start on one.
    private static let leaders: Set<String> = [
        "and", "but", "or", "so", "because", "that", "which", "who", "when", "while", "if", "then", "than", "to", "with",
        "for", "in", "on", "at", "from", "by", "as", "into", "over", "under", "about", "without", "before", "after",
        "until", "unless", "although", "though", "since", "where"
    ]

    static func lines(words: [String], widths: [CGFloat], space: CGFloat, maxWidth: CGFloat, paragraphStarts: Set<Int> = []) -> [Range<Int>] {
        guard !words.isEmpty, words.count == widths.count else { return [] }
        var out: [Range<Int>] = []
        var start = 0
        let ends = paragraphStarts.filter { $0 > 0 && $0 < words.count }.sorted() + [words.count]
        for end in ends where end > start {
            out += paragraph(words, widths, space, maxWidth, start..<end)
            start = end
        }
        return out
    }

    /// Least-cost breaks for one paragraph: full lines, breaks after punctuation, no orphans.
    private static func paragraph(_ words: [String], _ widths: [CGFloat], _ space: CGFloat, _ maxWidth: CGFloat, _ range: Range<Int>) -> [Range<Int>] {
        let base = range.lowerBound
        let n = range.count
        let keys = range.map { key(words[$0]) }
        let stops = range.map { stop(words[$0]) }
        var best = [CGFloat](repeating: .greatestFiniteMagnitude, count: n + 1)
        var from = [Int](repeating: 0, count: n + 1)
        best[0] = 0
        for j in 1...n {
            var width: CGFloat = 0
            var i = j - 1
            while i >= 0 {
                width += widths[base + i] + (i < j - 1 ? space : 0)
                if width > maxWidth && j - i > 1 { break }
                let isLast = j == n
                let slack = max(0, maxWidth - width) / maxWidth
                var cost = isLast ? 0 : 100 * slack * slack
                if j - i == 1 && n > 1 { cost += 34 }
                if !isLast {
                    switch stops[j - 1] {
                    case 2: cost -= 30
                    case 1: cost -= 18
                    default:
                        if binders.contains(keys[j - 1]) { cost += 26 }
                        cost += leaders.contains(keys[j]) ? -8 : 6
                    }
                }
                if best[i] + cost < best[j] {
                    best[j] = best[i] + cost
                    from[j] = i
                }
                i -= 1
            }
        }
        var out: [Range<Int>] = []
        var j = n
        while j > 0 {
            out.append((base + from[j])..<(base + j))
            j = from[j]
        }
        return out.reversed()
    }

    private static func key(_ word: String) -> String {
        String(word.lowercased().replacingOccurrences(of: "’", with: "'").filter { $0.isLetter || $0.isNumber || $0 == "'" })
    }

    /// 2 after a sentence, 1 after a clause, 0 mid-phrase.
    private static func stop(_ word: String) -> Int {
        guard let last = word.trimmingCharacters(in: CharacterSet(charactersIn: "\"”’')]")).last else { return 0 }
        if ".!?".contains(last) { return 2 }
        if ",;:—–".contains(last) { return 1 }
        return 0
    }
}

/// The script as the island shows it: a narrow column of short lines. The line being spoken stays
/// in the top row and the rows below glide up, so the eyes rest in one spot under the lens.
final class ScriptView: NSView {
    struct State: Equatable {
        let words: [String]
        let paragraphStarts: Set<Int>
        let nextWord: Int
        let isComplete: Bool
        var isPaused = false

        var progress: CGFloat {
            guard !words.isEmpty else { return 0 }
            return min(1, max(0, CGFloat(nextWord) / CGFloat(words.count)))
        }
    }

    /// One centered row of the script.
    struct Line: Equatable {
        let range: Range<Int>
        /// Word offsets from the line's left edge, already scaled.
        let xs: [CGFloat]
        let width: CGFloat
        /// Top of the row in scroll space.
        let y: CGFloat
        /// Below 1 only when a single word is wider than the column.
        let scale: CGFloat
    }

    private(set) var state: State?
    private(set) var status: String?
    private(set) var lines: [Line] = []

    var textSize: TextSize = .medium {
        didSet {
            guard oldValue != textSize else { return }
            widthCache.removeAll()
            layoutLines(snap: true)
            needsDisplay = true
        }
    }

    /// Height of a display notch above the first row.
    var topInset: CGFloat = 0 {
        didSet {
            guard oldValue != topInset else { return }
            needsDisplay = true
        }
    }

    private var widthCache: [String: CGFloat] = [:]
    private var lastLayoutWidth: CGFloat = 0

    // Layout and critically damped spring state.
    private var wordLine: [Int] = []
    private var cachedWords: [String] = []
    private var cachedParagraphs: Set<Int> = []
    private var cachedFontSize: CGFloat = 0
    private var cachedColumn: CGFloat = 0
    private var hasPosition = false
    private var currentScroll: CGFloat = 0
    private var targetScroll: CGFloat = 0
    private var scrollVelocity: CGFloat = 0
    private var markerLine = -1
    private var currentMarkerX: CGFloat = 0
    private var targetMarkerX: CGFloat = 0
    private var markerXVelocity: CGFloat = 0
    private var currentMarkerWidth: CGFloat = 0
    private var targetMarkerWidth: CGFloat = 0
    private var markerWidthVelocity: CGFloat = 0
    private var currentSpoken: CGFloat = 0
    private var targetSpoken: CGFloat = 0
    private var currentProgress: CGFloat = 0
    private var targetProgress: CGFloat = 0
    private var completionProgress: CGFloat = 0
    private var targetCompletion: CGFloat = 0
    private var currentDim: CGFloat = 0
    private var targetDim: CGFloat = 0

    // 60 fps timer that runs only while something is moving.
    private var animTimer: Timer?
    private var lastTick: CFTimeInterval = 0

    // The panel sizes itself from these.
    static let padX: CGFloat = 24
    static let topPad: CGFloat = 7
    static let bottomPad: CGFloat = 9
    /// Two full rows and the top of a third, which fades out.
    static let rows: CGFloat = 2.62
    /// Column width in ems: about 28 characters, a phrase the eye takes in without sweeping.
    static let columnEms: CGFloat = 15

    private static let gold = NSColor(srgbRed: 1.0, green: 0.84, blue: 0.38, alpha: 1.0)

    init() {
        super.init(frame: .zero)
        wantsLayer = true
        layerContentsRedrawPolicy = .onSetNeedsDisplay
    }
    required init?(coder: NSCoder) { fatalError() }

    deinit {
        animTimer?.invalidate()
    }

    override var isFlipped: Bool { true }
    // Clicks and drags fall through to the island.
    override func hitTest(_ point: NSPoint) -> NSView? { nil }

    override func setFrameSize(_ newSize: NSSize) {
        super.setFrameSize(newSize)
        if abs(newSize.width - lastLayoutWidth) > 0.5 {
            lastLayoutWidth = newSize.width
            layoutLines(snap: true)
            needsDisplay = true
        }
    }

    static func fontSize(_ size: TextSize) -> CGFloat {
        switch size {
        case .small: return 17
        case .medium: return 20
        case .large: return 24
        }
    }

    static func rowHeight(fontSize: CGFloat) -> CGFloat {
        let font = NSFont.systemFont(ofSize: fontSize, weight: .semibold)
        return ceil(font.ascender - font.descender) + (fontSize * 0.24).rounded()
    }

    /// Size of the island with its controls tucked away.
    static func islandSize(textSize: TextSize, topInset: CGFloat) -> NSSize {
        let size = fontSize(textSize)
        let height = ceil(rowHeight(fontSize: size) * rows)
        return NSSize(width: (size * columnEms).rounded() + 2 * padX, height: topInset + topPad + height + bottomPad)
    }

    var fontSize: CGFloat { Self.fontSize(textSize) }
    var font: NSFont { .systemFont(ofSize: fontSize, weight: .semibold) }
    var rowHeight: CGFloat { Self.rowHeight(fontSize: fontSize) }
    var columnWidth: CGFloat {
        max(120, min((fontSize * Self.columnEms).rounded(), bounds.width - 2 * Self.padX))
    }
    /// The block the script is drawn in, in this view's flipped coordinates. Nothing is drawn outside its width.
    var columnRect: NSRect {
        let width = columnWidth
        return NSRect(x: ((bounds.width - width) * 0.5).rounded(), y: topInset + Self.topPad, width: width, height: Self.rows * rowHeight)
    }
    /// Index into `lines` of the row being spoken.
    var currentLine: Int {
        guard let state, !wordLine.isEmpty else { return 0 }
        return wordLine[min(max(0, state.nextWord), wordLine.count - 1)]
    }

    private func width(of word: String) -> CGFloat {
        if let w = widthCache[word] { return w }
        let w = ceil((word as NSString).size(withAttributes: [.font: font, .kern: -0.01 * fontSize]).width)
        if widthCache.count > 4000 { widthCache.removeAll() }
        widthCache[word] = w
        return w
    }

    // MARK: - Display

    func show(_ newState: State, status: String?) {
        let scriptChanged = newState.words != cachedWords || newState.paragraphStarts != cachedParagraphs
        state = newState
        self.status = status
        if newState.words.isEmpty {
            lines = []
            wordLine = []
            cachedWords = []
            hasPosition = false
        } else {
            layoutLines(snap: scriptChanged || !hasPosition)
        }
        needsDisplay = true
        updateAnimationLoop()
    }

    /// Forgets the scroll position, so the next `show` lands on its row with no glide.
    func reset() {
        stopAnimationLoop()
        state = nil
        status = nil
        hasPosition = false
        needsDisplay = true
    }

    // MARK: - Layout & spring physics

    private func layoutLines(snap: Bool) {
        guard let state, !state.words.isEmpty else { return }
        let size = fontSize
        let column = columnWidth
        if state.words != cachedWords || state.paragraphStarts != cachedParagraphs
            || abs(size - cachedFontSize) > 0.1 || abs(column - cachedColumn) > 0.5 {
            cachedWords = state.words
            cachedParagraphs = state.paragraphStarts
            cachedFontSize = size
            cachedColumn = column

            let widths = state.words.map { width(of: $0) }
            let space = width(of: " ")
            let rowH = rowHeight
            let ranges = PhraseWrap.lines(words: state.words, widths: widths, space: space, maxWidth: column, paragraphStarts: state.paragraphStarts)
            var built: [Line] = []
            built.reserveCapacity(ranges.count)
            var owner = [Int](repeating: 0, count: state.words.count)
            var y: CGFloat = 0
            for (index, range) in ranges.enumerated() {
                // A paragraph break is a breath: a little air before the next row.
                if index > 0 && state.paragraphStarts.contains(range.lowerBound) { y += (rowH * 0.42).rounded() }
                var natural: CGFloat = 0
                for i in range { natural += widths[i] + (i > range.lowerBound ? space : 0) }
                let scale = natural > column ? column / natural : 1
                var xs: [CGFloat] = []
                var x: CGFloat = 0
                for i in range {
                    xs.append(x)
                    x += (widths[i] + space) * scale
                    owner[i] = index
                }
                built.append(Line(range: range, xs: xs, width: min(column, natural * scale), y: y, scale: scale))
                y += rowH
            }
            lines = built
            wordLine = owner
        }

        guard !lines.isEmpty else { return }
        let lastWord = state.words.count - 1
        let index = state.isComplete ? lastWord : min(max(0, state.nextWord), lastWord)
        let lineIndex = wordLine[index]
        let line = lines[lineIndex]
        targetScroll = line.y
        targetSpoken = CGFloat(state.isComplete ? state.words.count : index)
        targetCompletion = state.isComplete ? 1 : 0
        targetProgress = state.progress
        targetDim = state.isPaused ? 1 : 0
        targetMarkerX = ((column - line.width) * 0.5).rounded() + line.xs[index - line.range.lowerBound]
        targetMarkerWidth = width(of: state.words[index]) * line.scale

        if snap || !hasPosition {
            currentScroll = targetScroll
            scrollVelocity = 0
            currentSpoken = targetSpoken
            currentProgress = targetProgress
            completionProgress = targetCompletion
            currentDim = targetDim
            hasPosition = true
            markerLine = -1
        }
        // The marker glides along its own row and jumps between rows; the scroll carries the eye.
        if markerLine != lineIndex {
            markerLine = lineIndex
            currentMarkerX = targetMarkerX
            currentMarkerWidth = targetMarkerWidth
            markerXVelocity = 0
            markerWidthVelocity = 0
        }
    }

    private var isMoving: Bool {
        guard state != nil, hasPosition else { return false }
        if abs(currentScroll - targetScroll) > 0.25 || abs(scrollVelocity) > 0.5 { return true }
        if abs(currentMarkerX - targetMarkerX) > 0.25 || abs(markerXVelocity) > 0.5 { return true }
        if abs(currentMarkerWidth - targetMarkerWidth) > 0.25 || abs(markerWidthVelocity) > 0.5 { return true }
        if abs(currentSpoken - targetSpoken) > 0.01 { return true }
        if abs(currentProgress - targetProgress) > 0.001 { return true }
        if abs(completionProgress - targetCompletion) > 0.005 { return true }
        return abs(currentDim - targetDim) > 0.005
    }

    private func updateAnimationLoop() {
        guard isMoving else {
            stopAnimationLoop()
            return
        }
        guard animTimer == nil else { return }
        lastTick = CACurrentMediaTime()
        let timer = Timer(timeInterval: 1.0 / 60.0, repeats: true) { [weak self] _ in
            self?.tickAnimation()
        }
        RunLoop.main.add(timer, forMode: .common)
        animTimer = timer
    }

    private func stopAnimationLoop() {
        animTimer?.invalidate()
        animTimer = nil
    }

    private func tickAnimation() {
        let now = CACurrentMediaTime()
        let dt = CGFloat(min(1.0 / 20.0, max(1.0 / 120.0, now - lastTick)))
        lastTick = now

        // Critically damped: the row glides up and settles with no overshoot.
        stepCriticallyDamped(value: &currentScroll, velocity: &scrollVelocity, target: targetScroll, omega: 13, dt: dt)
        stepCriticallyDamped(value: &currentMarkerX, velocity: &markerXVelocity, target: targetMarkerX, omega: 22, dt: dt)
        stepCriticallyDamped(value: &currentMarkerWidth, velocity: &markerWidthVelocity, target: targetMarkerWidth, omega: 22, dt: dt)
        ease(&currentSpoken, to: targetSpoken, rate: 14, snap: 0.01, dt: dt)
        ease(&currentProgress, to: targetProgress, rate: 12, snap: 0.001, dt: dt)
        ease(&completionProgress, to: targetCompletion, rate: 9, snap: 0.005, dt: dt)
        ease(&currentDim, to: targetDim, rate: 10, snap: 0.005, dt: dt)

        needsDisplay = true
        if !isMoving { stopAnimationLoop() }
    }

    private func ease(_ value: inout CGFloat, to target: CGFloat, rate: CGFloat, snap: CGFloat, dt: CGFloat) {
        value += (target - value) * min(1, dt * rate)
        if abs(value - target) < snap { value = target }
    }

    private func stepCriticallyDamped(value: inout CGFloat, velocity: inout CGFloat, target: CGFloat, omega: CGFloat, dt: CGFloat) {
        let diff = value - target
        let expFactor = exp(-omega * dt)
        let newDiff = (diff + (velocity + omega * diff) * dt) * expFactor
        velocity = (velocity - omega * (velocity + omega * diff) * dt) * expFactor
        value = target + newDiff
        if abs(value - target) < 0.2 && abs(velocity) < 0.5 {
            value = target
            velocity = 0
        }
    }

    // MARK: - Drawing

    /// Brightness of unspoken text by row: the row being read is brightest, the rows after it step down.
    private func rowAlpha(_ row: CGFloat) -> CGFloat {
        if row <= 0 { return 0.97 }
        if row <= 1 { return 0.97 - 0.21 * row }
        if row <= 2 { return 0.76 - 0.24 * (row - 1) }
        return max(0.24, 0.52 - 0.2 * (row - 2))
    }

    override func draw(_ dirtyRect: NSRect) {
        guard let ctx = NSGraphicsContext.current?.cgContext, let state else { return }
        let column = columnRect
        let rowH = rowHeight
        guard !state.words.isEmpty, !lines.isEmpty else {
            if let status { drawStatus(status, y: 0, wraps: true) }
            return
        }

        let finishing = state.isComplete || completionProgress > 0.02
        // A status or the finish cue takes over a row; the script stops above it.
        let footerRow: CGFloat? = finishing ? 1 : (status != nil ? min(2, Self.rows - 0.62) : nil)
        let dim = 1 - 0.5 * currentDim
        let active = state.isComplete ? -1 : state.nextWord

        // Rows scroll up through a clip that reaches the top edge and feathers out at the bottom.
        let clip = CGRect(x: 0, y: 0, width: bounds.width, height: column.maxY)
        ctx.saveGState()
        ctx.clip(to: clip)
        ctx.beginTransparencyLayer(in: clip, auxiliaryInfo: nil)

        for (lineIndex, line) in lines.enumerated() {
            let row = (line.y - currentScroll) / rowH
            if row < -1.2 { continue }
            if row > Self.rows + 0.3 { break }
            if let footerRow, row > footerRow - 0.55 { break }

            // A word wider than the column shrinks to fit. Scaling the context keeps its spacing exact.
            let lineFont = font
            let textH = ceil(lineFont.ascender - lineFont.descender) * line.scale
            let textY = column.minY + line.y - currentScroll + floor((rowH - textH) * 0.5)
            let left = column.minX + ((column.width - line.width) * 0.5).rounded()
            let ahead = rowAlpha(row)
            // A finished row fades as it leaves through the top.
            let leaving = row < 0 ? max(0, 1 + row * 1.6) : 1

            ctx.saveGState()
            ctx.translateBy(x: left, y: textY)
            ctx.scaleBy(x: line.scale, y: line.scale)
            for (offset, i) in line.range.enumerated() {
                let spoken = min(1, max(0, currentSpoken - CGFloat(i)))
                var alpha = i == active ? 1 : ahead + (0.36 - ahead) * spoken
                alpha *= leaving * dim
                if alpha < 0.01 { continue }
                (state.words[i] as NSString).draw(at: NSPoint(x: line.xs[offset] / line.scale, y: 0), withAttributes: [
                    .font: lineFont,
                    .foregroundColor: NSColor.white.withAlphaComponent(alpha),
                    .kern: -0.01 * fontSize
                ])
            }
            ctx.restoreGState()

            // A thin gold rule under the word to say: where to land when the eyes come back from the lens.
            if lineIndex == markerLine && active >= 0 && currentMarkerWidth > 2 {
                let rule = NSRect(x: column.minX + currentMarkerX, y: textY + textH - 1, width: currentMarkerWidth, height: 2)
                let color = currentDim > 0.5 ? NSColor.white.withAlphaComponent(0.4) : Self.gold.withAlphaComponent(0.95)
                color.withAlphaComponent(color.alphaComponent * leaving * (1 - completionProgress)).setFill()
                NSBezierPath(roundedRect: rule, xRadius: 1, yRadius: 1).fill()
            }
        }

        ctx.setBlendMode(.destinationIn)
        let feather = rowH * 0.62
        let maskColors = [NSColor.white.cgColor, NSColor.clear.cgColor] as CFArray
        if let mask = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: maskColors, locations: [0, 1]) {
            ctx.drawLinearGradient(mask, start: CGPoint(x: 0, y: column.maxY - feather), end: CGPoint(x: 0, y: column.maxY),
                                   options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
        }
        ctx.setBlendMode(.normal)
        ctx.endTransparencyLayer()
        ctx.restoreGState()

        if let footerRow {
            let y = (column.minY + footerRow * rowH + max(0, (min(rowH, column.maxY - column.minY - footerRow * rowH) - 17) * 0.5)).rounded()
            if finishing {
                drawDone(y: y, alpha: max(completionProgress, state.isComplete ? 1 : 0))
            } else if let status {
                drawStatus(status, y: y)
            }
        }

        // How much script is left, along the floor of the island.
        let track = NSRect(x: column.minX, y: column.maxY + 3, width: column.width, height: 2)
        NSColor.white.withAlphaComponent(0.13).setFill()
        NSBezierPath(roundedRect: track, xRadius: 1, yRadius: 1).fill()
        let filled = (track.width * min(1, max(0, currentProgress))).rounded()
        if filled >= 2 {
            Self.gold.withAlphaComponent(0.9 * dim).setFill()
            NSBezierPath(roundedRect: NSRect(x: track.minX, y: track.minY, width: filled, height: 2), xRadius: 1, yRadius: 1).fill()
        }
    }

    private func drawDone(y: CGFloat, alpha: CGFloat) {
        let attrs: [NSAttributedString.Key: Any] = [
            .font: NSFont.systemFont(ofSize: 13.5, weight: .semibold),
            .foregroundColor: NSColor.white.withAlphaComponent(0.94 * alpha)
        ]
        let text = "Done" as NSString
        let size = text.size(withAttributes: attrs)
        let dot: CGFloat = 6
        let gap: CGFloat = 7
        let startX = ((bounds.width - (dot + gap + size.width)) * 0.5).rounded()
        Self.gold.withAlphaComponent(0.95 * alpha).setFill()
        NSBezierPath(ovalIn: NSRect(x: startX, y: y + (size.height - dot) * 0.5 + 0.5, width: dot, height: dot)).fill()
        text.draw(at: NSPoint(x: startX + dot + gap, y: y), withAttributes: attrs)
    }

    /// One line in a footer row. With no script the message has the whole column and may wrap.
    private func drawStatus(_ text: String, y: CGFloat, wraps: Bool = false) {
        let paragraph = NSMutableParagraphStyle()
        paragraph.alignment = .center
        paragraph.lineBreakMode = wraps ? .byWordWrapping : .byTruncatingTail
        let attrs: [NSAttributedString.Key: Any] = [
            .font: NSFont.systemFont(ofSize: 13, weight: .medium),
            .foregroundColor: NSColor.white.withAlphaComponent(0.78),
            .paragraphStyle: paragraph
        ]
        let column = columnRect
        guard wraps else {
            (text as NSString).draw(with: NSRect(x: column.minX, y: y, width: column.width, height: 20),
                                    options: [.usesLineFragmentOrigin, .truncatesLastVisibleLine], attributes: attrs)
            return
        }
        let needed = (text as NSString).boundingRect(with: NSSize(width: column.width, height: column.height),
                                                     options: [.usesLineFragmentOrigin], attributes: attrs).height
        let height = min(column.height, ceil(needed))
        (text as NSString).draw(with: NSRect(x: column.minX, y: (column.minY + (column.height - height) * 0.5).rounded(), width: column.width, height: height),
                                options: [.usesLineFragmentOrigin, .truncatesLastVisibleLine], attributes: attrs)
    }
}
