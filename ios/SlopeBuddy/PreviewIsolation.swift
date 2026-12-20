import Foundation

// The preview uses the same signed app ID, so isolate every mutable test store.
enum PreviewIsolation {
    #if SLOPEBUDDY_PLUS_PREVIEW
    static let enabled = true
    static let suffix = "-PlusPreview"
    static let defaults = UserDefaults(suiteName: "com.epioneer.slopebuddy.plus-preview")!
    #else
    static let enabled = false
    static let suffix = ""
    static let defaults = UserDefaults.standard
    #endif

    static func file(_ name: String) -> URL {
        let directory = URL.applicationSupportDirectory
        #if SLOPEBUDDY_PLUS_PREVIEW
        return directory.appending(path: "PlusPreview").appending(path: name)
        #else
        return directory.appending(path: name)
        #endif
    }

    static func seedProfile() {
        #if SLOPEBUDDY_PLUS_PREVIEW
        guard !defaults.bool(forKey: "previewProfileSeeded") else { return }
        for key in ["slope.profile.name"] {
            if let value = UserDefaults.standard.string(forKey: key) { defaults.set(value, forKey: key) }
        }
        try? FileManager.default.createDirectory(at: file("unused").deletingLastPathComponent(), withIntermediateDirectories: true)
        for name in ["SlopeBuddy-Profile.jpg", "SlopeBuddy-OriginalAvatar.jpg"] {
            let destination = file(name)
            if !FileManager.default.fileExists(atPath: destination.path) {
                try? FileManager.default.copyItem(at: URL.applicationSupportDirectory.appending(path: name), to: destination)
            }
        }
        defaults.set(true, forKey: "previewProfileSeeded")
        #endif
    }
}
