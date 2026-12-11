import Combine
import CoreLocation
import SwiftUI
import WebKit

struct PrototypeView: UIViewRepresentable {
    func makeCoordinator() -> Coordinator { Coordinator() }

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

    func updateUIView(_ view: WKWebView, context: Context) {}

    static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) {
        view.configuration.userContentController.removeScriptMessageHandler(forName: "slope")
    }

    @MainActor
    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate, WKURLSchemeHandler {
        weak var webView: WKWebView?
        private let recorder = Recorder()
        private let buddies = BuddyService()
        private let maps = OfficialMapStore()
        private var subscriptions = Set<AnyCancellable>()
        private var ready = false
        private var pendingUpdate = false
        private var foreground = false

        override init() {
            super.init()
            Publishers.Merge3(recorder.objectWillChange, buddies.objectWillChange, maps.objectWillChange)
                .sink { [weak self] _ in self?.scheduleSnapshot() }.store(in: &subscriptions)
            recorder.$location.compactMap { $0 }.removeDuplicates().sink { [weak self] fix in
                guard let self, self.recorder.session != nil, !self.recorder.paused else { return }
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
            if active { recorder.resume() }
            buddies.setForeground(active)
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
                resort: recorder.resort, candidates: recorder.candidates, location: recorder.location.map(Point.init),
                paused: recorder.paused, status: recorder.recordingStatus,
                buddy: BuddyState(configured: buddies.configured, isHost: buddies.membership?.host ?? false,
                    hasMembership: buddies.membership != nil, group: buddies.group, myStatus: buddies.myStatus,
                    inviteCode: buddies.inviteCode, busy: buddies.busy, activity: buddies.activity, error: buddies.error),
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
            case "start": recorder.start()
            case "end": recorder.end(); buddies.stopSharing()
            case "pause": recorder.togglePause(); if recorder.paused { buddies.pauseSharing() }
            case "locate": recorder.locate()
            case "retryMap": Task { await maps.load(.sugar) }
            case "choose":
                if let resort = recorder.candidates.first(where: { $0.id == text }) { recorder.choose(resort) }
            case "create":
                if recorder.session != nil { Task { await buddies.create(name: text) } }
            case "invite":
                if recorder.session != nil { Task { await buddies.invite(name: text) } }
            case "join": Task { await buddies.join(code: text) }
            case "accept": Task { await buddies.update("respond", status: "accepted") }
            case "decline": Task { await buddies.update("respond", status: "declined") }
            case "remove": Task { await buddies.update("remove", status: text) }
            case "close": Task { await buddies.update("close") }
            case "read": buddies.markRead()
            case "share":
                guard let code = buddies.inviteCode,
                      let scene = webView?.window?.windowScene,
                      let root = scene.keyWindow?.rootViewController else { return }
                let share = UIActivityViewController(activityItems: [
                    "Join my SlopeBuddy session. Open Buddies, paste this invite code, then accept.\n\n" + code
                ], applicationActivities: nil)
                share.popoverPresentationController?.sourceView = root.view
                (root.presentedViewController ?? root).present(share, animated: true)
            default: break
            }
            scheduleSnapshot()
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
            } else if url.path == "/" + filename, let root = Bundle.main.resourceURL {
                data = try? Data(contentsOf: root.appending(path: "Web/" + filename))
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
    let session: Day?
    let history: [Day]
    let resort: Resort?
    let candidates: [Resort]
    let location: Point?
    let paused: Bool
    let status: String
    let buddy: BuddyState
    let officialMapDate: Date?
    let officialMapFailed: Bool
}

private struct BuddyState: Encodable {
    let configured: Bool
    let isHost: Bool
    let hasMembership: Bool
    let group: BuddyService.Group?
    let myStatus: String?
    let inviteCode: String?
    let busy: Bool
    let activity: Bool
    let error: String?
}

private struct Point: Encodable {
    let latitude: Double
    let longitude: Double
    let accuracy: Double

    init(_ fix: SkiFix) {
        latitude = fix.latitude
        longitude = fix.longitude
        accuracy = fix.accuracy
    }
}

private struct Day: Encodable {
    struct Run: Encodable {
        let mi: Double
        let ft: Double
        let top: Double
        let sec: Double
        let points: [Point]

        init(_ run: SkiRun) {
            mi = run.distance / 1609.344
            ft = run.vertical * 3.28084
            top = run.topSpeed * 2.23694
            sec = run.duration
            let step = max(1, run.fixes.count / 240)
            points = run.fixes.enumerated().compactMap { index, fix in
                index % step == 0 || index == run.fixes.count - 1 ? Point(fix) : nil
            }
        }
    }

    let id: UUID
    let startedAt: Date
    let endedAt: Date?
    let resort: String?
    let match: Resort?
    let runs: [Run]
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
        mi = session.distance / 1609.344
        ft = session.vertical * 3.28084
        top = session.bestSpeed * 2.23694
        sec = max(0, (session.endedAt ?? .now).timeIntervalSince(session.startedAt).rounded(.down))
        down = runs.reduce(0) { $0 + $1.sec }
        speed = (session.lastFix?.speed ?? 0) * 2.23694
    }
}
