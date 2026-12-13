import SwiftUI

@main
@MainActor
struct SlopeBuddyWatchApp: App {
    @StateObject private var recorder = WatchRecorder()

    var body: some Scene {
        WindowGroup {
            WatchSkiDayView(recorder: recorder, outbox: recorder.outbox)
        }
        .backgroundTask(.watchConnectivity) { await recorder.outbox.processBackgroundUpdates() }
    }
}

private struct WatchSkiDayView: View {
    @ObservedObject var recorder: WatchRecorder
    @ObservedObject var outbox: WatchOutbox
    @Environment(\.scenePhase) private var scenePhase
    @State private var confirmEnd = false

    var body: some View {
        ScrollView {
            VStack(spacing: 9) {
                if let session = recorder.session {
                    Text(session.resort?.name ?? "Ski Day").font(.headline)
                    Text(session.startedAt, style: .timer).monospacedDigit()
                    stats(runs: session.visibleRuns.count, topSpeed: session.bestSpeed * 2.23694,
                          vertical: session.vertical * 3.28084)
                    if !recorder.recording {
                        Button("Resume Ski Day", action: recorder.startOrResume)
                            .buttonStyle(.borderedProminent)
                    }
                    Button("End Ski Day", role: .destructive) { confirmEnd = true }
                } else {
                    Button("Start Ski Day", action: recorder.startOrResume)
                        .buttonStyle(.borderedProminent)
                    if let latest = recorder.latest {
                        Text("Last Ski Day").font(.headline)
                        stats(runs: latest.runs, topSpeed: latest.topSpeed, vertical: latest.vertical)
                    }
                }
                if !recorder.status.isEmpty { Text(recorder.status).font(.footnote) }
                if outbox.pending > 0 {
                    Text("\(outbox.pending) awaiting iPhone sync").font(.footnote)
                    if let date = outbox.nextPendingDate {
                        Text(date, format: .dateTime.month().day().hour().minute()).font(.caption2)
                    }
                    Button("Sync now", action: outbox.sync)
                    if let problem = outbox.problem { Text(problem).font(.footnote) }
                }
            }
            .multilineTextAlignment(.center)
        }
        .onAppear { outbox.sync() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { outbox.sync() }
        }
        .alert("Ski resort required", isPresented: $recorder.resortRequired) {
            Button("OK", role: .cancel) {}
        } message: {
            Text("Get a GPS fix inside a ski resort before starting a session.")
        }
        .confirmationDialog("End this ski day?", isPresented: $confirmEnd) {
            Button("End Ski Day", role: .destructive, action: recorder.finish)
        }
    }

    private func stats(runs: Int, topSpeed: Double, vertical: Double) -> some View {
        VStack(spacing: 4) {
            Text("\(runs) \(runs == 1 ? "run" : "runs")").font(.title3.bold())
            Text("Top speed \(topSpeed.formatted(.number.precision(.fractionLength(1)))) mph")
            Text("Vertical \(vertical.formatted(.number.precision(.fractionLength(0)))) ft")
        }
        .font(.caption)
    }
}
