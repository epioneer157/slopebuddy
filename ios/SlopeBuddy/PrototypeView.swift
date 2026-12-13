import CoreImage.CIFilterBuiltins
import Combine
import CoreLocation
import MessageUI
import QuickLook
import UniformTypeIdentifiers
import SwiftUI
import WebKit

struct PrototypeView: UIViewRepresentable {
    let invitation: SlopeInvitation?
    let recorder: Recorder

    struct SlopeInvitation {
        let id = UUID()
        let code: String
    }

    func makeCoordinator() -> Coordinator { Coordinator(recorder: recorder) }

    func makeUIView(context: Context) -> WKWebView {
        let coordinator = context.coordinator
        let configuration = WKWebViewConfiguration()
        configuration.setURLSchemeHandler(coordinator, forURLScheme: "slopebuddy")
        configuration.userContentController.add(coordinator, name: "slope")
        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = coordinator
        webView.isOpaque = false
        webView.backgroundColor = UIColor(red: 0.02, green: 0.24, blue: 0.45, alpha: 1)
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.scrollView.keyboardDismissMode = .interactive
        coordinator.webView = webView
        webView.load(URLRequest(url: URL(string: "slopebuddy://app/index.html")!))
        return webView
    }

    func updateUIView(_ view: WKWebView, context: Context) {
        if let invitation { context.coordinator.receive(invitation) }
    }

    static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) {
        view.configuration.userContentController.removeScriptMessageHandler(forName: "slope")
    }

    @MainActor
    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate, WKURLSchemeHandler, MFMessageComposeViewControllerDelegate, UIDocumentPickerDelegate, QLPreviewControllerDataSource {
        weak var webView: WKWebView?
        private let recorder: Recorder
        private let buddies = BuddyService()
        private let maps = OfficialMapStore()
        private var subscriptions = Set<AnyCancellable>()
        private var ready = false
        private var pendingUpdate = false
        private var foreground = false
        private var openedInvitation: UUID?
        private var showingInvitation = false
        private var qrCode: String?
        private let marshallModelURL = URL.applicationSupportDirectory.appending(path: "Marshall-Hills.usdz")
        private var marshallModelStatus = ""
        private var sharing: Bool {
            guard let sessionID = recorder.session?.id.uuidString else { return false }
            return UserDefaults.standard.string(forKey: "slope.friends.sharingSession") == sessionID
        }

        func receive(_ invitation: SlopeInvitation) {
            guard invitation.id != openedInvitation else { return }
            openedInvitation = invitation.id
            showingInvitation = true
            Task { await buddies.openInvite(invitation.code, ownName: "", joinOnOpen: true) }
            scheduleSnapshot()
        }

        private func setSharing(_ enabled: Bool) {
            UserDefaults.standard.set(enabled ? recorder.session?.id.uuidString : nil, forKey: "slope.friends.sharingSession")
            recorder.setBuddySharing(sharing)
            if enabled { refreshBuddyLocation() }
            else { buddies.stopSharing() }
        }

        private func refreshBuddyLocation() {
            guard sharing, buddies.selectedGroup != nil else { return }
            if let fix = recorder.location, buddies.canShare(fix) {
                buddies.publish(fix)
            } else {
                recorder.requestSharingLocation()
            }
        }

        init(recorder: Recorder) {
            self.recorder = recorder
            super.init()
            recorder.setBuddySharing(sharing)
            Publishers.Merge3(recorder.objectWillChange, buddies.objectWillChange, maps.objectWillChange)
                .sink { [weak self] _ in self?.scheduleSnapshot() }.store(in: &subscriptions)
            recorder.$location.compactMap { $0 }.removeDuplicates().sink { [weak self] fix in
                guard let self, self.sharing else { return }
                self.buddies.publish(fix)
            }.store(in: &subscriptions)
            recorder.$resort.removeDuplicates().sink { [weak self] resort in
                Task { await self?.maps.load(resort) }
            }.store(in: &subscriptions)
            NotificationCenter.default.publisher(for: UIApplication.didBecomeActiveNotification)
                .sink { [weak self] _ in self?.activate(true) }.store(in: &subscriptions)
            NotificationCenter.default.publisher(for: UIApplication.didEnterBackgroundNotification)
                .sink { [weak self] _ in self?.activate(false) }.store(in: &subscriptions)
        }

        private func activate(_ active: Bool) {
            guard foreground != active else { return }
            foreground = active
            if active {
                recorder.resume()
                refreshBuddyLocation()
            }
            buddies.setForeground(active) { [weak self] in self?.refreshBuddyLocation() }
        }

        private func scheduleSnapshot() {
            guard ready, !pendingUpdate else { return }
            pendingUpdate = true
            Task { @MainActor [weak self] in
                try? await Task.sleep(for: .milliseconds(75))
                guard let self else { return }
                self.pendingUpdate = false
                self.pushSnapshot()
            }
        }

        private func pushSnapshot() {
            guard let webView else { return }
            let encoder = JSONEncoder()
            encoder.dateEncodingStrategy = .millisecondsSince1970
            let value = Snapshot(
                session: recorder.session.map(Day.init),
                history: recorder.history.map(Day.init),
                continuableSession: recorder.continuableSession.map(Day.init),
                watchSyncStatus: recorder.watchSyncStatus,
                marshall: MarshallTest(pin: recorder.marshallPin, watching: recorder.marshallWatching,
                    detected: recorder.marshallDetected, status: recorder.marshallStatus,
                    modelReady: FileManager.default.fileExists(atPath: marshallModelURL.path),
                    modelStatus: marshallModelStatus),
                resort: recorder.displayedResort, candidates: recorder.candidates, location: recorder.location.map(BuddyLocation.init),
                paused: recorder.paused, status: recorder.recordingStatus,
                buddy: BuddyState(configured: buddies.configured, hasIdentity: buddies.hasIdentity,
                    roster: buddies.roster, selectedGroup: buddies.selectedGroup, pendingCode: buddies.pendingCode, inviter: buddies.inviter, joinOnOpen: buddies.joinOnOpen,
                    invitationReady: buddies.inviteLink != nil, busy: buddies.busy,
                    activity: buddies.activity, error: buddies.error, sharing: sharing,
                    sharedLocationTime: buddies.sharedLocationTime,
                    openInvitation: showingInvitation, qrCode: qrCode),
                officialMapDate: maps.result(for: .sugar)?.date, officialMapFailed: maps.failed == "sugar"
            )
            guard let bytes = try? encoder.encode(value), let json = String(data: bytes, encoding: .utf8) else { return }
            webView.evaluateJavaScript("window.slopeReceive?.(\(json))")
        }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.scheme == "slopebuddy",
                  let body = message.body as? [String: Any], let action = body["action"] as? String else { return }
            let text = body["text"] as? String ?? ""
            switch action {
            case "ready":
                ready = true
                activate(UIApplication.shared.applicationState == .active)
                pushSnapshot()
            case "start":
                let id = (body["resumeId"] as? String).flatMap(UUID.init(uuidString:))
                if recorder.start(resuming: id) {
                    setSharing(text == "buddies" && !recorder.marshallWatching)
                }
            case "marshallPin":
                if let latitude = body["latitude"] as? Double, let longitude = body["longitude"] as? Double {
                    recorder.saveMarshallPin(latitude: latitude, longitude: longitude)
                }
            case "marshallToggle": recorder.toggleMarshallTest()
            case "watchCheck": recorder.checkWatchRecordings()
            case "marshallImportModel": importMarshallModel()
            case "marshallViewModel": viewMarshallModel()
            case "end": setSharing(false); recorder.end()
            case "pause":
                recorder.togglePause()
                refreshBuddyLocation()
            case "locate": recorder.locate()
            case "retryMap": Task { await maps.load(.sugar) }
            case "choose":
                if let resort = recorder.candidates.first(where: { $0.id == text }) { recorder.choose(resort) }
            case "invite":
                let name = body["name"] as? String ?? ""
                let email = body["email"] as? String ?? ""
                qrCode = nil
                Task { await buddies.invite(ownName: text, name: name, email: email) }
            case "join":
                let name = body["name"] as? String ?? ""
                let direct = body["direct"] as? Bool ?? false
                Task { await buddies.openInvite(text, ownName: name, joinOnOpen: direct) }
            case "accept": Task { await buddies.accept() }
            case "decline": buddies.discard()
            case "remove": Task { await buddies.remove(text) }
            case "read": buddies.markRead(text == "yes")
            case "handleInvitation": showingInvitation = false
            case "sharing": setSharing(text == "yes")
            case "selectGroup": buddies.select(text); refreshBuddyLocation()
            case "buddySafety":
                if sharing { Task { await buddies.reportSafety(text) } }
            case "buddyFound":
                if sharing, let incident = body["incident"] as? String {
                    Task { await buddies.found(text, incident: incident) }
                }
            case "buddyDismiss": Task { await buddies.dismissReceipt(text) }
            case "copyInvite":
                if let url = buddies.inviteLink { UIPasteboard.general.string = url.absoluteString }
            case "textInvite": textInvite()
            case "emailInvite":
                if let url = buddies.inviteLink, let email = buddies.inviteEmail {
                    var mail = URLComponents()
                    mail.scheme = "mailto"
                    mail.path = email
                    mail.queryItems = [
                        URLQueryItem(name:"subject", value:"Join my SlopeBuddy friends list"),
                        URLQueryItem(name:"body", value:"Open this one-time SlopeBuddy invitation: " + url.absoluteString)
                    ]
                    if let mailURL = mail.url { UIApplication.shared.open(mailURL) }
                }
            case "qr":
                if let url = buddies.inviteLink {
                    let filter = CIFilter.qrCodeGenerator()
                    filter.message = Data(url.absoluteString.utf8)
                    if let image = filter.outputImage?.transformed(by: CGAffineTransform(scaleX: 8, y: 8)),
                       let bitmap = CIContext().createCGImage(image, from: image.extent) {
                        qrCode = UIImage(cgImage: bitmap).pngData()?.base64EncodedString()
                    }
                }
            case "dismissQR": qrCode = nil
            default: break
            }
            scheduleSnapshot()
        }

        private func importMarshallModel() {
            guard let presenter = webView?.window?.rootViewController,
                  presenter.presentedViewController == nil,
                  let modelType = UTType(filenameExtension: "usdz") else { return }
            let picker = UIDocumentPickerViewController(forOpeningContentTypes: [modelType], asCopy: true)
            picker.delegate = self
            presenter.present(picker, animated: true)
        }

        func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
            guard let source = urls.first, source.pathExtension.lowercased() == "usdz" else { return }
            let access = source.startAccessingSecurityScopedResource()
            defer { if access { source.stopAccessingSecurityScopedResource() } }
            do {
                let model = try Data(contentsOf: source, options: .mappedIfSafe)
                try FileManager.default.createDirectory(at: marshallModelURL.deletingLastPathComponent(),
                                                        withIntermediateDirectories: true)
                try model.write(to: marshallModelURL, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
                marshallModelStatus = "3D model saved on this iPhone."
            } catch {
                marshallModelStatus = "Could not import the 3D model."
            }
            scheduleSnapshot()
        }

        private func viewMarshallModel() {
            guard FileManager.default.fileExists(atPath: marshallModelURL.path),
                  let presenter = webView?.window?.rootViewController,
                  presenter.presentedViewController == nil else { return }
            let preview = QLPreviewController()
            preview.dataSource = self
            presenter.present(preview, animated: true)
        }

        func numberOfPreviewItems(in controller: QLPreviewController) -> Int {
            FileManager.default.fileExists(atPath: marshallModelURL.path) ? 1 : 0
        }

        func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> any QLPreviewItem {
            marshallModelURL as NSURL
        }

        private func textInvite() {
            guard let link = buddies.inviteLink, let presenter = webView?.window?.rootViewController,
                  presenter.presentedViewController == nil else { return }
            let message = "Join my SlopeBuddy friends list: " + link.absoluteString
            if MFMessageComposeViewController.canSendText() {
                let composer = MFMessageComposeViewController()
                composer.body = message
                composer.messageComposeDelegate = self
                presenter.present(composer, animated: true)
            } else {
                let share = UIActivityViewController(activityItems: [message], applicationActivities: nil)
                presenter.present(share, animated: true)
            }
        }

        func messageComposeViewController(_ controller: MFMessageComposeViewController, didFinishWith result: MessageComposeResult) {
            controller.dismiss(animated: true)
        }

        func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = navigationAction.request.url else { decisionHandler(.cancel); return }
            if url.scheme == "slopebuddy", url.host == "app" {
                decisionHandler(.allow)
            } else {
                if navigationAction.navigationType == .linkActivated, url.scheme == "https" {
                    UIApplication.shared.open(url)
                }
                decisionHandler(.cancel)
            }
        }

        func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
            guard let url = task.request.url, url.host == "app" else {
                task.didFailWithError(URLError(.badURL))
                return
            }
            let filename = url.lastPathComponent
            let types = ["html":"text/html", "css":"text/css", "js":"application/javascript",
                         "json":"application/json", "webp":"image/webp", "png":"image/png", "jpg":"image/jpeg"]
            let ext = (filename as NSString).pathExtension
            var data: Data?
            if filename == "sugar-official.jpg" {
                data = maps.result(for: .sugar)?.imageData
            } else if let root = Bundle.main.resourceURL {
                let isTopLevel = url.path == "/" + filename
                let isPanoramaResource = url.path == "/map-study/" + filename
                if !filename.isEmpty && (isTopLevel || isPanoramaResource) && types[ext] != nil {
                    let folder = isPanoramaResource ? "Web/map-study" : "Web"
                    data = try? Data(contentsOf: root.appending(path: folder).appending(path: filename))
                }
            }
            guard let data, let type = types[ext] else {
                task.didFailWithError(URLError(.fileDoesNotExist)); return
            }
            task.didReceive(URLResponse(url: url, mimeType: type, expectedContentLength: data.count, textEncodingName: nil))
            task.didReceive(data)
            task.didFinish()
        }

        func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
    }
}

private struct Snapshot: Encodable {
    let sessionPanorama = true
    let session: Day?
    let history: [Day]
    let continuableSession: Day?
    let watchSyncStatus: String
    let marshall: MarshallTest
    let resort: Resort?
    let candidates: [Resort]
    let location: BuddyLocation?
    let paused: Bool
    let status: String
    let buddy: BuddyState
    let officialMapDate: Date?
    let officialMapFailed: Bool
}

private struct MarshallTest: Encodable {
    let pin: Resort?
    let watching: Bool
    let detected: Bool
    let status: String
    let modelReady: Bool
    let modelStatus: String
}

private struct BuddyState: Encodable {
    let configured: Bool
    let hasIdentity: Bool
    let roster: BuddyService.Roster?
    let selectedGroup: String?
    let pendingCode: String?
    let inviter: String?
    let joinOnOpen: Bool
    let invitationReady: Bool
    let busy: Bool
    let activity: Bool
    let error: String?
    let sharing: Bool
    let sharedLocationTime: Date?
    let openInvitation: Bool
    let qrCode: String?
}

private struct Point: Encodable {
    let latitude: Double
    let longitude: Double
    let accuracy: Double
    let elevation: Double

    init(_ fix: SkiFix) {
        latitude = fix.latitude
        longitude = fix.longitude
        accuracy = fix.accuracy
        elevation = fix.elevation
    }
}

private struct Day: Encodable {
    struct Run: Encodable {
        let mi: Double
        let ft: Double
        let top: Double
        let sec: Double
        let segments: [[Point]]

        init(_ run: SkiRun) {
            mi = run.distance / 1609.344
            ft = run.vertical * 3.28084
            top = run.topSpeed * 2.23694
            sec = run.duration
            let step = max(1, run.fixes.count / 240)
            segments = run.segments.map { segment in
                segment.enumerated().compactMap { index, fix in
                    index % step == 0 || index == segment.count - 1 ? Point(fix) : nil
                }
            }
        }
    }

    let id: UUID
    let startedAt: Date
    let endedAt: Date?
    let resort: String?
    let match: Resort?
    let runs: [Run]
    let track: [[Point]]?
    let movementMode: Bool
    let mi: Double
    let ft: Double
    let top: Double
    let sec: Double
    let down: Double
    let speed: Double

    init(_ session: SkiSession) {
        id = session.id
        startedAt = session.startedAt
        endedAt = session.endedAt
        resort = session.resort?.key
        match = session.resort
        runs = session.visibleRuns.map(Run.init)
        track = session.movement.map { Run($0).segments }
        movementMode = session.resort?.key == "marshall-hill"
        mi = session.distance / 1609.344
        ft = session.vertical * 3.28084
        top = session.bestSpeed * 2.23694
        sec = max(0, (session.endedAt ?? .now).timeIntervalSince(session.startedAt).rounded(.down))
        down = session.movement?.duration ?? runs.reduce(0) { $0 + $1.sec }
        speed = (session.lastFix?.speed ?? 0) * 2.23694
    }
}
