import Foundation

enum SpeechEngineKind: String, CaseIterable {
    case parakeet
    case apple

    var label: String {
        switch self {
        case .parakeet: return "Parakeet On-Device"
        case .apple: return "Apple Speech"
        }
    }
}

enum TextSize: String, CaseIterable {
    case small
    case medium
    case large

    var label: String { rawValue.capitalized }

    var smaller: TextSize {
        switch self {
        case .small, .medium: return .small
        case .large: return .medium
        }
    }

    var larger: TextSize {
        switch self {
        case .small: return .medium
        case .medium, .large: return .large
        }
    }
}

/// Everything Eyeline remembers between launches.
final class AppSettings {
    private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
    }

    /// Falls back to a short sample until the user edits or clears it.
    var script: String {
        get { defaults.string(forKey: "script") ?? Self.sampleScript }
        set { defaults.set(newValue, forKey: "script") }
    }

    var textSize: TextSize {
        get { TextSize(rawValue: defaults.string(forKey: "textSize") ?? "") ?? .medium }
        set { defaults.set(newValue.rawValue, forKey: "textSize") }
    }

    /// Used by Apple Speech. Parakeet v2 hears every English accent with one model.
    var speechLocale: String {
        get { defaults.string(forKey: "speechLocale") ?? "en_US" }
        set { defaults.set(newValue, forKey: "speechLocale") }
    }

    var speechEngine: SpeechEngineKind {
        get { SpeechEngineKind(rawValue: defaults.string(forKey: "speechEngine") ?? "") ?? .parakeet }
        set { defaults.set(newValue.rawValue, forKey: "speechEngine") }
    }

    /// How far right of the screen's center the island sits, in points. For a camera that is off-center.
    var islandOffsetX: Double {
        get { defaults.double(forKey: "islandOffsetX") }
        set { defaults.set(newValue, forKey: "islandOffsetX") }
    }

    /// The display the island hangs from. 0 until the user moves it off the primary display.
    var islandDisplayID: UInt32 {
        get { UInt32(truncatingIfNeeded: defaults.integer(forKey: "islandDisplayID")) }
        set { defaults.set(Int(newValue), forKey: "islandDisplayID") }
    }

    var islandVisible: Bool {
        get { defaults.object(forKey: "islandVisible") as? Bool ?? true }
        set { defaults.set(newValue, forKey: "islandVisible") }
    }

    static let sampleScript = """
    Hi, this is Eyeline. The script follows my voice in short lines right under the camera, so my eyes stay on the lens.

    If I skip a word or stumble, it keeps my place. When I stop talking, it waits.
    """

    static let speechLocales: [(id: String, name: String)] = [
        ("en_US", "English (US)"), ("en_GB", "English (UK)"), ("en_IN", "English (India)"),
        ("en_AU", "English (Australia)"), ("en_CA", "English (Canada)"), ("en_IE", "English (Ireland)"),
        ("en_NZ", "English (New Zealand)"), ("en_SG", "English (Singapore)"), ("en_ZA", "English (South Africa)")
    ]
}
