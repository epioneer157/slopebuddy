import ImageIO
import PhotosUI
import SwiftUI

struct MarshallPhotoAlbum: View {
    private struct Photo: Identifiable {
        let url: URL
        var id: URL { url }
    }

    @Environment(\.dismiss) private var dismiss
    @State private var selection: [PhotosPickerItem] = []
    @State private var photos: [Photo] = []
    @State private var viewing: Photo?
    @State private var removing: Photo?
    @State private var importing = false
    @State private var status = ""

    private let folder = URL.applicationSupportDirectory.appending(path: "Marshall Hills Photos")
    private let columns = [GridItem(.adaptive(minimum: 104), spacing: 12)]

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Text("Select photos of your house and driveway from Photos. They stay on this device.")
                        .font(.subheadline).foregroundStyle(.secondary)
                    PhotosPicker(selection: $selection, matching: .images) {
                        Label("Choose from Photos", systemImage: "photo.on.rectangle")
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(importing)
                    if importing { ProgressView("Adding photos…") }
                    if !status.isEmpty { Text(status).font(.footnote).foregroundStyle(.secondary) }
                    LazyVGrid(columns: columns, spacing: 12) {
                        ForEach(Array(photos.enumerated()), id: \.element.id) { index, photo in
                            Button { viewing = photo } label: {
                                Color.secondary.opacity(0.12)
                                    .aspectRatio(1, contentMode: .fit)
                                    .overlay {
                                        if let image = UIImage(contentsOfFile: photo.url.path) {
                                            Image(uiImage: image).resizable().scaledToFill()
                                        }
                                    }
                                    .clipped()
                                    .clipShape(.rect(cornerRadius: 12))
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel("View house photo \(index + 1)")
                        }
                    }
                }
                .padding(20)
                .frame(maxWidth: 820)
                .frame(maxWidth: .infinity)
            }
            .navigationTitle("Marshall Hills photos")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            .task { reload() }
            .onChange(of: selection) { _, items in
                guard !items.isEmpty else { return }
                Task { await add(items) }
            }
            .sheet(item: $viewing) { photo in
                NavigationStack {
                    Group {
                        if let image = UIImage(contentsOfFile: photo.url.path) {
                            Image(uiImage: image).resizable().scaledToFit()
                        }
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .navigationTitle("House photo")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) { Button("Done") { viewing = nil } }
                        ToolbarItem(placement: .confirmationAction) {
                            Button("Remove from SlopeBuddy", role: .destructive) { removing = photo }
                        }
                    }
                    .confirmationDialog("Remove this photo from SlopeBuddy?",
                        isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }),
                        presenting: removing) { item in
                        Button("Remove photo", role: .destructive) { remove(item) }
                    } message: { _ in
                        Text("The original stays in Photos.")
                    }
                }
            }
        }
    }

    private func reload() {
        let files = (try? FileManager.default.contentsOfDirectory(at: folder,
            includingPropertiesForKeys: [.creationDateKey], options: .skipsHiddenFiles)) ?? []
        photos = files.filter { $0.pathExtension == "jpg" }.sorted { left, right in
            let first = (try? left.resourceValues(forKeys: [.creationDateKey]).creationDate) ?? .distantPast
            let second = (try? right.resourceValues(forKeys: [.creationDateKey]).creationDate) ?? .distantPast
            return first == second ? left.lastPathComponent < right.lastPathComponent : first < second
        }.map(Photo.init(url:))
    }

    private func add(_ items: [PhotosPickerItem]) async {
        guard !importing else { return }
        importing = true
        status = ""
        defer { importing = false; selection = []; reload() }
        var count = 0
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            var privateFolder = folder
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try privateFolder.setResourceValues(values)
            for item in items {
                if let data = try? await item.loadTransferable(type: Data.self),
                   let jpeg = photoJPEG(data) {
                    let url = folder.appending(path: UUID().uuidString).appendingPathExtension("jpg")
                    do {
                        try jpeg.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
                        count += 1
                    } catch { continue }
                }
            }
            status = count == items.count ? "\(count) \(count == 1 ? "photo" : "photos") added." :
                "Added \(count) of \(items.count) photos. You can try the others again."
        } catch {
            status = "Couldn’t save these photos on this device."
        }
    }

    private func photoJPEG(_ data: Data) -> Data? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              let thumbnail = CGImageSourceCreateThumbnailAtIndex(source, 0, [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceCreateThumbnailWithTransform: true,
                kCGImageSourceThumbnailMaxPixelSize: 1700,
              ] as CFDictionary) else { return nil }
        return UIImage(cgImage: thumbnail).jpegData(compressionQuality: 0.85)
    }

    private func remove(_ item: Photo) {
        do {
            try FileManager.default.removeItem(at: item.url)
            viewing = nil
            status = ""
            reload()
        } catch {
            viewing = nil
            status = "Couldn’t remove this photo from SlopeBuddy."
        }
    }
}
