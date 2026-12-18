import AppKit

/// Follows the script with your voice. Owns the microphone, the speech engine and the aligner,
/// and draws where you are into the island's script view.
final class Prompter {
    let view = ScriptView()
    private let settings: AppSettings
    /// Where the audio comes from. Checks swap in recorded speech.
    var mic: AudioSource = MicCapture() {
        didSet {
            oldValue.stop()
            oldValue.onState = { _ in }
            listenToMic()
        }
    }
    private var engine: SpeechEngine?
    private var engineState: SpeechState?
    private var banner: String?
    private(set) var aligner: ScriptAligner
    /// The island is up. The engine is loaded and, unless paused, the microphone is open.
    private(set) var isActive = false
    /// The microphone is closed and the script holds its place.
    private(set) var isPaused = false
    private(set) var micState: MicCapture.State = .idle
    private var lastContextWord = Int.min

    /// Off while a check feeds events directly, with no engine and no audio.
    var audioEnabled = true
    /// Pause or the microphone changed. The app updates its menu and the island's button.
    var onChange: () -> Void = {}

    init(settings: AppSettings) {
        self.settings = settings
        aligner = ScriptAligner(script: settings.script)
        view.textSize = settings.textSize
        listenToMic()
    }

    private func listenToMic() {
        micState = .idle
        mic.onState = { [weak self] state in
            guard let self else { return }
            self.micState = state
            self.render()
            self.onChange()
        }
    }

    // MARK: Lifecycle

    /// The island came up: load the engine and start listening.
    func start() {
        guard !isActive else { return }
        isActive = true
        isPaused = false
        startEngine()
        render()
    }

    /// The island went away: close the microphone and unload the engine.
    func stop() {
        guard isActive else { return }
        isActive = false
        isPaused = false
        stopEngine()
        view.reset()
    }

    /// Pausing closes the microphone at once. The engine stays loaded, so resuming is instant.
    func setPaused(_ paused: Bool) {
        guard isActive, paused != isPaused else { return }
        isPaused = paused
        if engine != nil {
            if paused { mic.stop() } else { mic.start() }
        }
        render()
        onChange()
    }

    /// Picks up a new engine or language choice.
    func restartEngine() {
        guard isActive else { return }
        stopEngine()
        startEngine()
        render()
    }

    private func startEngine() {
        guard audioEnabled, engine == nil else { return }
        let preference: SpeechEnginePreference = settings.speechEngine == .parakeet ? .parakeet : .lowLatency
        let e = SpeechEngine(locale: SpeechEngine.resolveLocale(settings.speechLocale), preference: preference)
        e.onEvent = { [weak self] in self?.handle($0) }
        e.onState = { [weak self] in
            self?.engineState = $0
            self?.render()
        }
        e.onBanner = { [weak self] in
            self?.banner = $0
            self?.render()
        }
        engine = e
        refreshContextualStrings(force: true)
        // The tap thread hands each buffer straight to the engine, which queues it and returns.
        mic.onSample = { [weak e] in e?.enqueue($0) }
        e.start()
        if !isPaused { mic.start() }
    }

    private func stopEngine() {
        mic.stop()
        lastContextWord = Int.min
        banner = nil
        engineState = nil
        engine?.stop()
        engine = nil
    }

    /// Tells the recognizer which unusual words are coming up, a dozen words at a time.
    private func refreshContextualStrings(force: Bool = false) {
        guard let engine else { return }
        let current = aligner.nextWord
        guard force || abs(current - lastContextWord) >= 12 else { return }
        lastContextWord = current
        engine.updateContextualStrings(aligner.upcomingContextStrings())
    }

    func handle(_ event: SpeechEvent) {
        guard isActive, !isPaused else { return }
        aligner.apply(event)
        refreshContextualStrings()
        render()
    }

    // MARK: Script

    var script: String { settings.script }

    func setScript(_ text: String) {
        settings.script = text
        aligner = ScriptAligner(script: text)
        refreshContextualStrings(force: true)
        render()
    }

    /// Back to the first word, listening again.
    func resetScript() {
        aligner.reset()
        refreshContextualStrings(force: true)
        if isPaused {
            setPaused(false)
        } else {
            render()
        }
    }

    func step(_ delta: Int) {
        aligner.step(delta)
        refreshContextualStrings(force: true)
        render()
    }

    func setTextSize(_ size: TextSize) {
        settings.textSize = size
        view.textSize = size
        render()
    }

    // MARK: Rendering

    private var status: String? {
        switch micState {
        case .denied: return "Microphone access is off"
        case .noInput: return "No microphone found"
        case .failed: return "The microphone didn’t start"
        case .idle, .running: break
        }
        switch engineState {
        case .downloading(_, let detail)?: return detail
        case .unavailable(let reason)?: return reason
        default: break
        }
        if aligner.isEmpty { return "Add a script" }
        if isPaused && !aligner.isComplete { return "Paused" }
        if let banner, !banner.isEmpty { return banner }
        return nil
    }

    func render() {
        guard isActive else { return }
        let state = ScriptView.State(
            words: aligner.words,
            paragraphStarts: aligner.paragraphStarts,
            nextWord: aligner.nextWord,
            isComplete: aligner.isComplete,
            isPaused: isPaused
        )
        view.show(state, status: status)
    }
}
