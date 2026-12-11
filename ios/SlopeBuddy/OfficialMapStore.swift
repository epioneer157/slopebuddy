import SwiftUI

@MainActor
final class OfficialMapStore: ObservableObject {
    struct Cached {
        let imageData: Data
        let date: Date
    }

    @Published private var cached: [String: Cached] = [:]
    @Published private(set) var loading: String?
    @Published private(set) var failed: String?

    func result(for resort: Resort?) -> Cached? { resort.flatMap { cached[$0.id] } }

    func load(_ resort: Resort?) async {
        guard let resort, let source = resort.officialMap, cached[resort.id] == nil, loading != resort.id else { return }
        loading = resort.id
        failed = nil
        defer { loading = nil }
        let target = URL.applicationSupportDirectory.appending(path: "OfficialMaps/Sugar.jpg")
        do {
            if let bytes = try? Data(contentsOf: target),
               UIImage(data: bytes) != nil,
               let date = try? target.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate {
                cached[resort.id] = Cached(imageData: bytes, date: date)
                return
            }
            let (data, response) = try await URLSession.shared.data(from: source)
            guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode),
                  UIImage(data: data) != nil else { throw URLError(.cannotDecodeContentData) }
            try FileManager.default.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
            try data.write(to: target, options: .atomic)
            let date = try target.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate ?? .now
            cached[resort.id] = Cached(imageData: data, date: date)
        } catch {
            if !Task.isCancelled { failed = resort.id }
        }
    }
}
