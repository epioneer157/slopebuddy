import SwiftUI
import WidgetKit

private struct SkiEntry: TimelineEntry {
    let date: Date
    let snapshot: ComplicationSnapshot?
}

private struct SkiTimeline: TimelineProvider {
    func placeholder(in context: Context) -> SkiEntry {
        SkiEntry(date: .now, snapshot: nil)
    }

    func getSnapshot(in context: Context, completion: @escaping (SkiEntry) -> Void) {
        completion(SkiEntry(date: .now, snapshot: ComplicationSnapshot.load()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<SkiEntry>) -> Void) {
        completion(Timeline(entries: [SkiEntry(date: .now, snapshot: ComplicationSnapshot.load())],
                            policy: .never))
    }
}

private struct StatsFace: View {
    @Environment(\.widgetFamily) private var family
    let entry: SkiEntry

    var body: some View {
        Group {
            switch family {
            case .accessoryCircular, .accessoryCorner:
                VStack(spacing: 1) {
                    Image(systemName: "figure.skiing.downhill").widgetAccentable()
                    Text(entry.snapshot.map { String($0.runs) } ?? "–").font(.headline)
                }
            case .accessoryInline:
                Label(entry.snapshot.map { "\($0.runs) runs" } ?? "SlopeBuddy", systemImage: "figure.skiing.downhill")
            default:
                VStack(alignment: .leading, spacing: 1) {
                    Label(entry.snapshot?.isRecording == true ? "Recording" : "SlopeBuddy", systemImage: "figure.skiing.downhill")
                        .font(.caption.bold()).widgetAccentable()
                    if let snapshot = entry.snapshot {
                        Text("\(snapshot.runs) runs · \(snapshot.topSpeed.formatted(.number.precision(.fractionLength(0)))) mph")
                        Text("\(snapshot.vertical.formatted(.number.precision(.fractionLength(0)))) ft vertical")
                    } else {
                        Text("Start a ski day")
                    }
                }
                .font(.caption2)
            }
        }
        .containerBackground(for: .widget) { Color.clear }
    }
}

private struct SkiStatsWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: ComplicationSnapshot.statsKind, provider: SkiTimeline()) { entry in
            StatsFace(entry: entry)
        }
        .configurationDisplayName("Ski Day Stats")
        .description("See your run count, top speed, and vertical.")
        .supportedFamilies([.accessoryCircular, .accessoryCorner, .accessoryInline, .accessoryRectangular])
    }
}

private struct LaunchFace: View {
    @Environment(\.widgetFamily) private var family

    var body: some View {
        Group {
            if family == .accessoryInline {
                Label("SlopeBuddy", systemImage: "figure.skiing.downhill")
            } else {
                Image(systemName: "figure.skiing.downhill").font(.title2).widgetAccentable()
                    .accessibilityLabel("Open SlopeBuddy")
            }
        }
        .containerBackground(for: .widget) { Color.clear }
    }
}

private struct SkiLaunchWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: ComplicationSnapshot.launchKind, provider: SkiTimeline()) { _ in LaunchFace() }
            .configurationDisplayName("Open SlopeBuddy")
            .description("Open SlopeBuddy from your watch face.")
            .supportedFamilies([.accessoryCircular, .accessoryCorner, .accessoryInline])
    }
}

@main
struct SkiComplications: WidgetBundle {
    var body: some Widget {
        SkiStatsWidget()
        SkiLaunchWidget()
    }
}
