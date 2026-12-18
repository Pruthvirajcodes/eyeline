import AVFoundation
import CoreMedia

/// Something that delivers audio while it runs. The app listens to the microphone. Checks play recorded speech.
protocol AudioSource: AnyObject {
    /// Called off the main thread with each buffer. Must not block.
    var onSample: (CMSampleBuffer) -> Void { get set }
    /// Called on the main thread.
    var onState: (MicCapture.State) -> Void { get set }
    func start()
    func stop()
}

/// The default microphone through `AVAudioEngine`. No capture session and no camera, so other apps keep
/// their own audio and video. Running only while the teleprompter listens: `stop()` releases the device.
final class MicCapture: AudioSource {
    enum State: Equatable {
        case idle
        case running
        /// Microphone access is off for Eyeline in System Settings.
        case denied
        /// No input device, or one that reports no channels.
        case noInput
        case failed(String)
    }

    /// Called on the audio tap's thread with each buffer. Must not block.
    var onSample: (CMSampleBuffer) -> Void = { _ in }
    /// Called on the main thread.
    var onState: (State) -> Void = { _ in }

    private(set) var state: State = .idle {
        didSet { if oldValue != state { onState(state) } }
    }

    private var engine: AVAudioEngine?
    private var configObserver: NSObjectProtocol?
    /// True between `start()` and `stop()`, including while the permission prompt is up.
    private var wanted = false

    static var isAuthorized: Bool { AVCaptureDevice.authorizationStatus(for: .audio) == .authorized }

    /// Asks for the microphone the first time, then starts the tap. Call on the main thread.
    func start() {
        wanted = true
        guard engine == nil else { return }
        switch AVCaptureDevice.authorizationStatus(for: .audio) {
        case .authorized:
            startEngine()
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .audio) { [weak self] granted in
                DispatchQueue.main.async {
                    guard let self, self.wanted, self.engine == nil else { return }
                    if granted { self.startEngine() } else { self.state = .denied }
                }
            }
        default:
            state = .denied
        }
    }

    /// Stops the tap and lets go of the microphone at once. Call on the main thread.
    func stop() {
        wanted = false
        teardown()
        state = .idle
    }

    private func startEngine() {
        let engine = AVAudioEngine()
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        // A Mac with no microphone reports an empty format, and tapping it raises an exception.
        guard format.sampleRate > 0, format.channelCount > 0 else {
            state = .noInput
            return
        }
        let sink = onSample
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, time in
            // The engine reuses `buffer` after this returns, so the sample takes a copy.
            if let sample = Self.sampleBuffer(from: buffer, sampleTime: time.isSampleTimeValid ? time.sampleTime : 0) {
                sink(sample)
            }
        }
        engine.prepare()
        do {
            try engine.start()
        } catch {
            input.removeTap(onBus: 0)
            state = .failed(error.localizedDescription)
            return
        }
        self.engine = engine
        // A new default input or sample rate stops the engine. Start again on the new device.
        configObserver = NotificationCenter.default.addObserver(
            forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main
        ) { [weak self] _ in
            guard let self, self.wanted else { return }
            self.teardown()
            self.startEngine()
        }
        state = .running
    }

    private func teardown() {
        if let configObserver { NotificationCenter.default.removeObserver(configObserver) }
        configObserver = nil
        guard let engine else { return }
        self.engine = nil
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
    }

    /// Copies a tap buffer into the `CMSampleBuffer` the speech engine takes. Any PCM layout the
    /// hardware delivers passes through as it is. The engine converts to what each recognizer wants.
    static func sampleBuffer(from buffer: AVAudioPCMBuffer, sampleTime: Int64) -> CMSampleBuffer? {
        let frames = CMItemCount(buffer.frameLength)
        let rate = Int32(buffer.format.sampleRate.rounded())
        guard frames > 0, rate > 0,
              let description = try? CMAudioFormatDescription(audioStreamBasicDescription: buffer.format.streamDescription.pointee)
        else { return nil }
        var timing = CMSampleTimingInfo(duration: CMTime(value: 1, timescale: rate),
                                        presentationTimeStamp: CMTime(value: sampleTime, timescale: rate),
                                        decodeTimeStamp: .invalid)
        var sample: CMSampleBuffer?
        guard CMSampleBufferCreate(allocator: nil, dataBuffer: nil, dataReady: false, makeDataReadyCallback: nil,
                                   refcon: nil, formatDescription: description, sampleCount: frames,
                                   sampleTimingEntryCount: 1, sampleTimingArray: &timing, sampleSizeEntryCount: 0,
                                   sampleSizeArray: nil, sampleBufferOut: &sample) == noErr, let sample,
              CMSampleBufferSetDataBufferFromAudioBufferList(sample, blockBufferAllocator: nil, blockBufferMemoryAllocator: nil,
                                                             flags: 0, bufferList: buffer.audioBufferList) == noErr
        else { return nil }
        return sample
    }
}
