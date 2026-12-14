import ImageIO
import PhotosUI
import StoreKit
import SwiftUI
import UIKit

struct HeadshotGallery: Decodable {
    let account: UUID
    let purchaseAvailable: Bool
    let sandboxAvailable: Bool
    let images: [String]
}

struct HeadshotServiceError: Error {
    let status: Int?
    let reason: String?
}

@MainActor
final class HeadshotStore: ObservableObject {
    private static let productID = "com.epioneer.slopebuddy.headshots4"
    private static let pendingKey = "slope.headshots.pendingApproval"
    private static let consentKey = "slope.headshots.selfieAuthorized"
    private let buddies: BuddyService
    private let draftURL = URL.applicationSupportDirectory.appending(path: "SlopeBuddy-HeadshotSelfie.jpg")
    private var updates: Task<Void, Never>?
    private var purchase: VerificationResult<StoreKit.Transaction>?
    private var account: UUID?
    private var product: Product?
    private var name = ""
    private var serviceAvailable = false
    private var sandboxAvailable = false

    @Published private(set) var images: [String] = []
    @Published private(set) var selfie: UIImage?
    @Published private(set) var price: String?
    @Published private(set) var busy = false
    @Published private(set) var needsDelivery = false
    @Published private(set) var pending = UserDefaults.standard.bool(forKey: HeadshotStore.pendingKey)
    @Published private(set) var status = ""
    @Published private(set) var generating = false
    @Published private(set) var deliveryRevision = 0
    @Published private(set) var hasSelfieConsent = UserDefaults.standard.bool(forKey: HeadshotStore.consentKey)
    @Published private(set) var purchasingPack = false

    init(buddies: BuddyService) {
        self.buddies = buddies
        selfie = (try? Data(contentsOf: draftURL)).flatMap { UIImage(data: $0) }
        updates = Task { [weak self] in
            for await update in StoreKit.Transaction.updates {
                await self?.transactionUpdated(update)
            }
        }
    }

    deinit { updates?.cancel() }

    func open(name: String) async {
        guard !busy else { return }
        self.name = name
        busy = true
        defer { busy = false }
        await refreshGallery()
        await refreshPrice()
        await recoverPurchase()
    }

    func prepareSelfie(_ item: PhotosPickerItem) async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        do {
            guard let data = try await item.loadTransferable(type: Data.self),
                  let source = CGImageSourceCreateWithData(data as CFData, nil),
                  let thumbnail = CGImageSourceCreateThumbnailAtIndex(source, 0, [
                    kCGImageSourceCreateThumbnailFromImageAlways: true,
                    kCGImageSourceCreateThumbnailWithTransform: true,
                    kCGImageSourceThumbnailMaxPixelSize: 768,
                  ] as CFDictionary) else { throw URLError(.cannotDecodeContentData) }
            let image = UIImage(cgImage: thumbnail)
            guard let jpeg = image.jpegData(compressionQuality: 0.8), jpeg.count <= 480_000 else {
                throw URLError(.dataLengthExceedsMaximum)
            }
            try FileManager.default.createDirectory(at: draftURL.deletingLastPathComponent(),
                                                    withIntermediateDirectories: true)
            setSelfieConsent(false)
            try jpeg.write(to: draftURL, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            var file = draftURL
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try? file.setResourceValues(values)
            selfie = image
            status = pending ? "Apple is waiting for purchase approval." : ""
        } catch {
            status = "Couldn’t prepare this selfie. Try another photo."
        }
    }

    func clearSelfie() {
        setSelfieConsent(false)
        try? FileManager.default.removeItem(at: draftURL)
        selfie = nil
    }

    func setSelfieConsent(_ allowed: Bool) {
        hasSelfieConsent = allowed
        UserDefaults.standard.set(allowed, forKey: Self.consentKey)
    }

    func buy() async {
        guard !busy, !pending, selfie != nil, hasSelfieConsent, let product, let account else { return }
        busy = true
        purchasingPack = true
        defer {
            purchasingPack = false
            busy = false
        }
        await recoverPurchase()
        guard !needsDelivery, selfie != nil else { return }
        status = ""
        do {
            switch try await product.purchase(options: [.appAccountToken(account)]) {
            case .success(let result):
                guard case .verified = result else {
                    status = "Apple couldn’t verify this purchase."
                    return
                }
                await deliver(result)
            case .pending:
                setPending(true)
                status = "Apple is waiting for purchase approval."
            case .userCancelled:
                break
            @unknown default:
                status = "Apple couldn’t complete this purchase."
            }
        } catch {
            status = "Couldn’t start the purchase. Try again."
        }
    }

    func retry() async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        if purchase == nil { await recoverPurchase() }
        if let purchase { await deliver(purchase) }
    }

    func image(_ id: String) async throws -> UIImage {
        let bytes = try await buddies.headshotImage(id: id)
        guard let image = UIImage(data: bytes) else { throw URLError(.cannotDecodeContentData) }
        return image
    }

    func deleteAvatar(_ id: String) async throws {
        try await buddies.deleteHeadshot(id: id)
        images.removeAll { $0 == id }
    }

    private func refreshGallery() async {
        guard !name.isEmpty else {
            status = "Save your profile name before creating a headshot pack."
            return
        }
        do {
            let gallery = try await buddies.headshotGallery(name: name)
            account = gallery.account
            serviceAvailable = gallery.purchaseAvailable
            sandboxAvailable = gallery.sandboxAvailable
            images = gallery.images
        } catch {
            serviceAvailable = false
            status = "Couldn’t load your saved headshots. Try again."
        }
    }

    private func refreshPrice() async {
        product = nil
        price = nil
        guard serviceAvailable else {
            if status.isEmpty { status = "Headshot purchases are currently unavailable." }
            return
        }
        if case .some(.verified(let app)) = try? await AppTransaction.shared,
           app.environment == .sandbox, !sandboxAvailable {
            status = "Headshot purchases are unavailable in this test build."
            return
        }
        let products = try? await Product.products(for: [Self.productID])
        product = products?.first { $0.type == .consumable }
        price = product?.displayPrice
        if price == nil { status = "Headshot purchases are currently unavailable." }
    }

    private func recoverPurchase() async {
        for await result in StoreKit.Transaction.unfinished {
            guard case .verified(let transaction) = result, matches(transaction) else { continue }
            purchase = result
            needsDelivery = true
            setPending(false)
            status = selfie == nil ? "Choose a selfie to finish your saved purchase." : "Your purchase is ready to finish."
            return
        }
        if pending { status = "Apple is waiting for purchase approval." }
    }

    private func matches(_ transaction: StoreKit.Transaction) -> Bool {
        transaction.productID == Self.productID && transaction.appAccountToken == account &&
            transaction.revocationDate == nil
    }

    private func transactionUpdated(_ update: VerificationResult<StoreKit.Transaction>) async {
        guard !busy, case .verified(let transaction) = update, matches(transaction) else { return }
        busy = true
        defer { busy = false }
        await deliver(update)
    }

    private func setPending(_ value: Bool) {
        pending = value
        UserDefaults.standard.set(value, forKey: Self.pendingKey)
    }

    private func deliver(_ result: VerificationResult<StoreKit.Transaction>) async {
        guard case .verified(let transaction) = result else { return }
        purchase = result
        needsDelivery = true
        setPending(false)
        generating = true
        defer { generating = false }
        status = "Creating four headshots. This may take a minute or two."
        do {
            let consent = UserDefaults.standard.bool(forKey: Self.consentKey)
            let photo = consent ? try? Data(contentsOf: draftURL) : nil
            let sandbox = transaction.environment == .sandbox
            let delivered = try await buddies.deliverHeadshots(transaction: transaction.id, sandbox: sandbox,
                photo: photo, proof: sandbox ? result.jwsRepresentation : nil)
            await transaction.finish()
            purchase = nil
            needsDelivery = false
            clearSelfie()
            if let delivered, !delivered.isEmpty {
                images = delivered + images.filter { !delivered.contains($0) }
                status = "Your four headshots are ready. Tap a portrait to use it."
            } else {
                status = ""
                await refreshGallery()
            }
            deliveryRevision += 1
        } catch let error as HeadshotServiceError where error.status == 422 {
            status = "Choose a selfie to finish this purchase."
        } catch let error as HeadshotServiceError where error.status == 409 {
            status = "Your headshots are still being created. Check again in a moment."
        } catch let error as HeadshotServiceError {
            if error.reason?.hasPrefix("apple_") == true {
                status = "Apple couldn’t verify the saved purchase. Retry with Finish purchase. If it fails again, contact support with code \(error.reason ?? "apple")."
            } else if error.reason == "image_billing" {
                status = "The image service is out of credits. Your purchase is saved for a retry."
            } else if error.reason == "image_timeout" {
                status = "The image service took too long. Your purchase is saved. Tap Finish purchase to retry."
            } else if let reason = error.reason, reason.hasPrefix("image_") {
                status = "The image service couldn’t create the pack. Your purchase is saved. Support code: \(reason)."
            } else {
                status = "Your purchase is saved. Try again to finish creating your headshots."
            }
        } catch {
            status = "Your purchase is saved. Try again to finish creating your headshots."
        }
    }
}

struct HeadshotEditor: View {
    @ObservedObject var store: HeadshotStore
    let name: String
    let originalPhoto: UIImage?
    let activeHeadshotID: String?
    let removeAvatar: (String?) -> Bool
    let useAvatar: (UIImage, String?) -> Bool

    private enum AvatarToDelete {
        case original
        case purchased(String)

        var isPurchased: Bool {
            if case .purchased = self { return true }
            return false
        }
    }

    @Environment(\.dismiss) private var dismiss
    @State private var picker: PhotosPickerItem?
    @State private var selectionStatus = ""
    @State private var showDeliveryToast = false
    @State private var pendingDeletion: AvatarToDelete?
    @State private var confirmDeletion = false
    @State private var deleting = false
    @State private var deletedOriginal = false
    @State private var deletedActive = false

    var body: some View {
        NavigationStack {
            ScrollViewReader { scroll in
                ScrollView {
                    VStack(alignment: .leading, spacing: 18) {
                        if (originalPhoto != nil && !deletedOriginal) || !store.images.isEmpty || !selectionStatus.isEmpty {
                            portraits.id("avatar-options")
                        }
                        purchasePanel
                    }
                    .padding(20)
                    .frame(maxWidth: 680)
                    .frame(maxWidth: .infinity)
                }
                .onChange(of: store.deliveryRevision) {
                    if !store.images.isEmpty {
                        scroll.scrollTo("avatar-options", anchor: .top)
                        showDeliveryToast = true
                    }
                }
            }
            .background(Color(red: 0.92, green: 0.95, blue: 0.98))
            .overlay(alignment: .bottom) {
                if showDeliveryToast {
                    HeadshotToast(message: store.status)
                        .padding(16)
                        .task(id: store.deliveryRevision) {
                            try? await Task.sleep(for: .seconds(5))
                            if !Task.isCancelled { showDeliveryToast = false }
                        }
                        .onTapGesture { showDeliveryToast = false }
                }
            }
            .navigationTitle("Cartoon headshots")
            .navigationBarTitleDisplayMode(.inline)
            .toolbarColorScheme(.light, for: .navigationBar)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Done") { dismiss() }.tint(Self.ink) }
            }
            .alert("Delete avatar?", isPresented: $confirmDeletion, presenting: pendingDeletion) { target in
                Button("Cancel", role: .cancel) { pendingDeletion = nil }
                Button("Delete", role: .destructive) {
                    pendingDeletion = nil
                    Task { await deleteAvatar(target) }
                }
            } message: { target in
                Text(target.isPurchased ? "You purchased this avatar. Deleting it is permanent. Are you sure?" :
                    "This removes the original photo from SlopeBuddy. Are you sure?")
            }
            .task { await store.open(name: name) }
            .onChange(of: picker) { _, item in
                guard let item else { return }
                Task {
                    await store.prepareSelfie(item)
                    picker = nil
                }
            }
        }
        .environment(\.colorScheme, .light)
    }

    private static let ink = Color(red: 0.03, green: 0.19, blue: 0.32)
    private static let muted = Color(red: 0.26, green: 0.35, blue: 0.45)

    private var portraits: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Choose your avatar").font(.title3.bold()).foregroundStyle(Self.ink).accessibilityAddTraits(.isHeader)
            if let originalPhoto, !deletedOriginal {
                HStack(spacing: 8) {
                    Button {
                        selectAvatar(originalPhoto, id: nil)
                    } label: {
                        HStack {
                            Image(uiImage: originalPhoto).resizable().scaledToFill()
                                .frame(width: 48, height: 48).clipShape(Circle()).accessibilityHidden(true)
                            Text(activeHeadshotID == nil || deletedActive ? "Original photo · Current avatar" : "Use original photo")
                            Spacer()
                        }
                    }
                    .buttonStyle(HeadshotButtonStyle(primary: false))
                    deleteButton(.original, label: "Delete original photo")
                }
            }
            if !store.images.isEmpty {
                LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 12) {
                    ForEach(Array(store.images.enumerated()), id: \.element) { index, id in
                        SavedHeadshotTile(store: store, id: id, number: index + 1) { image in
                            selectAvatar(image, id: id)
                        }
                        .accessibilityAddTraits(activeHeadshotID == id && !deletedActive ? .isSelected : [])
                        .overlay(alignment: .topTrailing) {
                            deleteButton(.purchased(id), label: "Delete purchased avatar \(index + 1)")
                        }
                    }
                }
            }
            if !selectionStatus.isEmpty { HeadshotToast(message: selectionStatus) }
        }
    }

    private func deleteButton(_ target: AvatarToDelete, label: String) -> some View {
        Button {
            pendingDeletion = target
            confirmDeletion = true
        } label: {
            Image(systemName: "trash")
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(Self.ink)
                .frame(width: 44, height: 44)
                .background(.white, in: Circle())
        }
        .buttonStyle(.plain)
        .disabled(deleting)
        .accessibilityLabel(label)
    }

    private func deleteAvatar(_ target: AvatarToDelete) async {
        guard !deleting else { return }
        deleting = true
        defer { deleting = false }
        do {
            switch target {
            case .original:
                guard removeAvatar(nil) else { throw CocoaError(.fileWriteUnknown) }
                deletedOriginal = true
            case .purchased(let id):
                try await store.deleteAvatar(id)
                if id == activeHeadshotID {
                    deletedActive = true
                    guard removeAvatar(id) else { throw CocoaError(.fileWriteUnknown) }
                }
            }
            selectionStatus = ""
        } catch {
            selectionStatus = "Couldn’t finish deleting the avatar."
        }
    }

    private func selectAvatar(_ image: UIImage, id: String?) {
        guard !deleting else { return }
        if useAvatar(image, id) { dismiss() }
        else { selectionStatus = "Couldn’t save your avatar. Tap it to try again." }
    }

    private var purchaseLabel: String {
        if let price = store.price {
            return store.images.isEmpty ? "Generate 4 for \(price)" : "Buy 4 more for \(price)"
        }
        return "Create avatars"
    }

    private var purchasePanel: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 14) {
                Image(systemName: "mountain.2.fill")
                    .font(.system(size: 29, weight: .semibold))
                    .foregroundStyle(Self.ink)
                    .frame(width: 58, height: 58)
                    .background(Color(red: 0.84, green: 0.94, blue: 1), in: RoundedRectangle(cornerRadius: 16))
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 4) {
                    Text("Your mountain look").font(.title2.bold()).accessibilityAddTraits(.isHeader)
                    Text("Four animated-style ski avatars from one selfie.").font(.subheadline)
                }
                .foregroundStyle(Self.ink)
            }
            Text("Choose a selfie to send to OpenAI. Your headshots are saved here. Buddies only see the one you use as your avatar.")
                .font(.subheadline).foregroundStyle(Self.muted)
            if let selfie = store.selfie {
                HStack {
                    Image(uiImage: selfie).resizable().scaledToFill().frame(width: 58, height: 58).clipShape(Circle())
                        .accessibilityHidden(true)
                    Button("Remove selfie") { store.clearSelfie() }
                        .tint(Self.ink).disabled(store.busy || store.pending)
                }
            }
            if store.price != nil || store.needsDelivery {
                PhotosPicker(store.selfie == nil ? "Choose a selfie" : "Choose a different selfie",
                             selection: $picker, matching: .images)
                    .buttonStyle(HeadshotButtonStyle(primary: false))
                    .disabled(store.busy || store.pending)
            }
            if store.selfie != nil {
                Toggle("I agree to send this selfie to OpenAI", isOn: Binding(
                    get: { store.hasSelfieConsent }, set: { store.setSelfieConsent($0) }))
                    .font(.subheadline)
                    .tint(Color(red: 1, green: 0.41, blue: 0.02))
                    .disabled(store.busy || store.pending)
            }
            if store.purchasingPack || store.generating {
                Button {} label: {
                    HStack(spacing: 10) {
                        ProgressView().tint(.white).accessibilityHidden(true)
                        Text(purchaseLabel)
                    }
                }
                .buttonStyle(HeadshotButtonStyle(primary: true, showsProgress: true))
                .disabled(true)
                .accessibilityLabel(store.generating ? "Creating your four headshots" : "Processing your purchase")
            } else if store.needsDelivery {
                Button("Finish purchase") { Task { await store.retry() } }
                    .buttonStyle(HeadshotButtonStyle(primary: true))
                    .disabled(store.busy || store.selfie == nil || !store.hasSelfieConsent)
            } else if store.pending {
                Button("Check purchase") { Task { await store.retry() } }
                    .buttonStyle(HeadshotButtonStyle(primary: true))
                    .disabled(store.busy)
            } else if store.price != nil {
                Button(purchaseLabel) { Task { await store.buy() } }
                    .buttonStyle(HeadshotButtonStyle(primary: true))
                    .disabled(store.busy || store.selfie == nil || !store.hasSelfieConsent)
            } else if !store.busy && !name.isEmpty {
                Button("Refresh") { Task { await store.open(name: name) } }
                    .buttonStyle(HeadshotButtonStyle(primary: false))
            }
            if !store.status.isEmpty, !store.generating, !store.status.hasPrefix("Your four headshots are ready.") {
                HeadshotToast(message: store.status)
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.white, in: RoundedRectangle(cornerRadius: 16))
    }
}

private struct HeadshotToast: View {
    let message: String

    var body: some View {
        HStack(spacing: 10) {
            ZStack {
                Circle().fill(LinearGradient(colors: [.white, Color(red: 0.83, green: 0.94, blue: 1)],
                                             startPoint: .top, endPoint: .bottom))
                Circle().strokeBorder(Color(red: 0.08, green: 0.24, blue: 0.38), lineWidth: 1.5)
                VStack(spacing: 1) {
                    HStack(spacing: 5) {
                        Circle().frame(width: 3, height: 3)
                        Circle().frame(width: 3, height: 3)
                    }
                    Text("◡").font(.system(size: 10, weight: .bold))
                }
                .foregroundStyle(Color(red: 0.08, green: 0.24, blue: 0.38))
            }
            .frame(width: 28, height: 28)
            .accessibilityHidden(true)
            Text(message).font(.footnote.weight(.semibold))
                .foregroundStyle(Color(red: 0.09, green: 0.16, blue: 0.27))
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(12)
        .background {
            RoundedRectangle(cornerRadius: 15)
                .fill(Color(red: 1, green: 0.98, blue: 0.93))
                .shadow(color: Color(red: 0.65, green: 0.72, blue: 0.81), radius: 0, x: 0, y: 3)
        }
        .overlay(RoundedRectangle(cornerRadius: 15).strokeBorder(Color(red: 0.15, green: 0.22, blue: 0.34), lineWidth: 2))
        .accessibilityAddTraits(.updatesFrequently)
    }
}

private struct HeadshotButtonStyle: ButtonStyle {
    let primary: Bool
    var showsProgress = false
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        let ink = Color(red: 0.03, green: 0.19, blue: 0.32)
        let fill = primary ? Color(red: 1, green: 0.41, blue: 0.02) : .white
        let edge = primary ? Color.clear : Color(red: 0.77, green: 0.83, blue: 0.88)
        let shape = RoundedRectangle(cornerRadius: 12)
        configuration.label
            .font(.headline)
            .foregroundStyle(primary ? .white : ink)
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .frame(maxWidth: .infinity, minHeight: 46)
            .background(fill, in: shape)
            .overlay(shape.strokeBorder(edge, lineWidth: 1))
            .opacity(showsProgress ? 1 : isEnabled ? (configuration.isPressed ? 0.82 : 1) : 0.52)
    }
}

private struct SavedHeadshotTile: View {
    @ObservedObject var store: HeadshotStore
    let id: String
    let number: Int
    let choose: (UIImage) -> Void

    @State private var image: UIImage?
    @State private var failed = false

    var body: some View {
        Button {
            if let image { choose(image) }
            else if failed { Task { await load() } }
        } label: {
            Color.secondary.opacity(0.12).aspectRatio(1, contentMode: .fit)
                .overlay {
                    if let image { Image(uiImage: image).resizable().scaledToFill() }
                    else if failed { Label("Retry", systemImage: "arrow.clockwise") }
                    else { ProgressView() }
                }
                .clipShape(.rect(cornerRadius: 12))
        }
        .buttonStyle(.plain)
        .disabled(image == nil && !failed)
        .accessibilityLabel(failed ? "Reload headshot \(number)" : "Use headshot \(number) as avatar")
        .task { if image == nil { await load() } }
    }

    private func load() async {
        failed = false
        do { image = try await store.image(id) }
        catch { failed = !Task.isCancelled }
    }
}
