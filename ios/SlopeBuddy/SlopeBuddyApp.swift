import MapKit
import SwiftUI

private let navy = Color(red: 0.015, green: 0.15, blue: 0.28)
private let orange = Color(red: 0.99, green: 0.34, blue: 0.02)

@main
struct SlopeBuddyApp: App {
    @StateObject private var recorder = Recorder()

    var body: some Scene {
        WindowGroup { RootView(recorder: recorder).tint(orange) }
    }
}

struct RootView: View {
    @ObservedObject var recorder: Recorder
    @Environment(\.scenePhase) private var phase
    @StateObject private var maps = OfficialMapStore()
    @StateObject private var buddies = BuddyService()
    @State private var tab = 0
    @State private var savedSession: SkiSession?

    var body: some View {
        TabView(selection: $tab) {
            NavigationStack { sessionView }
                .tabItem { Label("Session", systemImage: "figure.skiing.downhill") }.tag(0)
            NavigationStack {
                BuddiesView(service: buddies, recording: recorder.session != nil) {
                    savedSession = nil
                    tab = 2
                }
            }
            .tabItem { Label("Buddies", systemImage: "person.2") }.tag(1)
            .badge(buddies.activity && tab != 1 ? Text(" ") : nil)
            NavigationStack {
                RunsView(session: savedSession ?? recorder.session ?? recorder.history.first,
                    resort: savedSession?.resort ?? recorder.resort ?? recorder.history.first?.resort,
                    location: recorder.location, maps: maps, buddies: savedSession == nil ? buddies.visibleMembers : [])
            }
            .tabItem { Label("Runs", systemImage: "point.bottomleft.forward.to.point.topright.scurvepath") }.tag(2)
            NavigationStack {
                List(recorder.history) { session in
                    Button {
                        savedSession = session
                        tab = 2
                    } label: {
                        VStack(alignment: .leading) {
                            Text(session.resort?.name ?? "Ski Session").font(.headline)
                            Text("\(session.visibleRuns.count) runs · \(miles(session.distance))")
                            Text(session.startedAt.formatted(date: .abbreviated, time: .shortened))
                                .font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
                .overlay {
                    if recorder.history.isEmpty { ContentUnavailableView("No ski sessions", systemImage: "clock") }
                }
                .navigationTitle("History")
            }
            .tabItem { Label("History", systemImage: "clock") }.tag(3)
        }
        .onChange(of: phase, initial: true) { previous, next in
            if next == .active, previous == next { recorder.resume() }
            buddies.setForeground(next == .active)
        }
        .onChange(of: recorder.session?.lastFix) { _, fix in
            if let fix { buddies.publish(fix) }
        }
        .onChange(of: tab) { _, value in
            if value == 1 { buddies.markRead() }
        }
        .onChange(of: recorder.authorization) { _, value in
            if value == .denied || value == .restricted { buddies.stopSharing() }
        }
        .task(id: recorder.resort?.id) { await maps.load(recorder.resort) }
    }

    private var sessionView: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                if let session = recorder.session {
                    Label("Ski Session In Progress", systemImage: "location.fill").font(.headline)
                    Text(session.lastFix == nil ? recorder.recordingStatus : "Last GPS fix at \(recorder.recordingStatus)")
                        .font(.subheadline).foregroundStyle(.secondary)
                    SessionTotals(session: session)
                    Button("View Runs") { savedSession = nil; tab = 2 }.buttonStyle(.borderedProminent)
                    Button("End Session", role: .destructive) {
                        recorder.end()
                        buddies.stopSharing()
                        savedSession = nil
                        tab = 2
                    }.buttonStyle(.bordered)
                } else {
                    if let path = Bundle.main.url(forResource: "ski-hero", withExtension: "webp"),
                       let image = UIImage(contentsOfFile: path.path) {
                        Image(uiImage: image).resizable().scaledToFit().clipShape(.rect(cornerRadius: 22))
                            .accessibilityHidden(true)
                    }
                    Text("Track, Analyze,\nRelive Your Ski Days").font(.title.bold().italic()).foregroundStyle(navy)
                    Button {
                        savedSession = nil
                        recorder.start()
                        if recorder.session != nil { tab = 2 }
                    } label: {
                        Label("Start Ski Session", systemImage: "play.fill").frame(maxWidth: .infinity)
                    }.buttonStyle(.borderedProminent).controlSize(.large)
                    if !recorder.recordingStatus.isEmpty { Text(recorder.recordingStatus).font(.footnote) }
                }
                if let resort = recorder.resort {
                    Label(resort.name, systemImage: "mountain.2").font(.headline)
                    if let date = maps.result(for: resort)?.date {
                        Text("Official map downloaded \(date.formatted(date: .abbreviated, time: .shortened))")
                            .font(.footnote).foregroundStyle(.secondary)
                    }
                } else if recorder.candidates.count > 1 {
                    Text("Which resort are you at?").font(.headline)
                    ForEach(recorder.candidates) { candidate in
                        Button(candidate.name) { recorder.choose(candidate) }
                    }
                } else {
                    Button("Find My Resort", systemImage: "location") { recorder.locate() }
                }
            }.padding()
        }.navigationTitle("SlopeBuddy")
    }
}

struct SessionTotals: View {
    let session: SkiSession
    var body: some View {
        LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 10) {
            metric("Total Runs", String(session.visibleRuns.count))
            metric("Total Distance", miles(session.distance))
            metric("Total Vertical", feet(session.vertical))
            metric("Best Speed", mph(session.bestSpeed))
        }
    }

    private func metric(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(label).font(.caption)
            Text(value).font(.title3.bold()).monospacedDigit()
        }.frame(maxWidth: .infinity, alignment: .leading).padding()
            .background(.blue.opacity(0.09), in: .rect(cornerRadius: 12))
    }
}

func miles(_ value: Double) -> String { String(format: "%.2f mi", value / 1609.344) }
func feet(_ value: Double) -> String { "\(Int((value * 3.28084).rounded()).formatted()) ft" }
func mph(_ value: Double) -> String { String(format: "%.1f mph", value * 2.23694) }

@MainActor
final class OfficialMapStore: ObservableObject {
    struct Cached {
        let image: UIImage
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
               let image = UIImage(data: bytes),
               let date = try? target.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate {
                cached[resort.id] = Cached(image: image, date: date)
                return
            }
            let (data, response) = try await URLSession.shared.data(from: source)
            guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode),
                  let image = UIImage(data: data) else { throw URLError(.cannotDecodeContentData) }
            try FileManager.default.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
            try data.write(to: target, options: .atomic)
            let date = try target.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate ?? .now
            cached[resort.id] = Cached(image: image, date: date)
        } catch {
            if !Task.isCancelled { failed = resort.id }
        }
    }
}

struct RunsView: View {
    let session: SkiSession?
    let resort: Resort?
    let location: SkiFix?
    @ObservedObject var maps: OfficialMapStore
    let buddies: [BuddyMember]
    @State private var showOfficial = false
    @State private var selectedRun: UUID?
    @State private var camera: MapCameraPosition = .automatic

    private var runs: [SkiRun] { session?.visibleRuns ?? [] }
    private var mapCenter: CLLocationCoordinate2D {
        if let fix = session?.lastFix ?? location { return fix.coordinate }
        let center = resort ?? .sugar
        return CLLocationCoordinate2D(latitude: center.latitude, longitude: center.longitude)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if let resort {
                    Text(resort.name).font(.headline)
                    if resort.officialMap != nil {
                        Picker("Map", selection: $showOfficial) {
                            Text("Official Trail Map").tag(true)
                            Text("Terrain Map").tag(false)
                        }.pickerStyle(.segmented)
                        if let cached = maps.result(for: resort) {
                            Text("Official map downloaded \(cached.date.formatted(date: .abbreviated, time: .shortened))")
                                .font(.footnote).foregroundStyle(.secondary)
                        }
                    }
                }
                if showOfficial, let official = maps.result(for: resort) {
                    ScrollView([.horizontal, .vertical]) {
                        Image(uiImage: official.image).resizable().scaledToFit()
                            .frame(minWidth: 340).accessibilityLabel("Sugar Mountain official trail map")
                    }.frame(height: 380)
                    Text("View recorded GPS tracks and buddy locations on Terrain Map.").font(.footnote)
                } else {
                    if showOfficial {
                        if maps.failed == resort?.id, let resort {
                            Button("Retry Official Map Download") { Task { await maps.load(resort) } }
                            Text("Showing Terrain Map.").font(.footnote)
                        } else {
                            ProgressView("Downloading official map…")
                        }
                    }
                    terrain
                }
                if let session {
                    SessionTotals(session: session)
                    Text("Runs").font(.title2.bold())
                    if runs.isEmpty { Text("Completed downhill runs will appear here.").foregroundStyle(.secondary) }
                    ForEach(Array(runs.enumerated()), id: \.element.id) { index, run in
                        Button {
                            showOfficial = false
                            selectedRun = selectedRun == run.id ? nil : run.id
                            if let first = run.fixes.first { center(on: first.coordinate, span: 0.014) }
                        } label: {
                            VStack(alignment: .leading, spacing: 5) {
                                Text("Run \(index + 1)").font(.headline)
                                Text("\(miles(run.distance)) · \(feet(run.vertical)) · \(mph(run.topSpeed))")
                                Text(Duration.seconds(run.duration).formatted(.time(pattern: .minuteSecond))).font(.caption)
                            }.frame(maxWidth: .infinity, alignment: .leading).padding(12)
                                .background(.blue.opacity(0.09), in: .rect(cornerRadius: 12))
                        }.buttonStyle(.plain)
                    }
                }
            }.padding()
        }.navigationTitle("Trail Map & Runs")
            .onAppear { center(on: mapCenter) }
            .onChange(of: resort?.id) { _, _ in center(on: mapCenter) }
            .onChange(of: session?.lastFix != nil) { _, _ in center(on: mapCenter) }
            .task(id: resort?.id) { await maps.load(resort) }
    }

    private var terrain: some View {
        Map(position: $camera) {
            ForEach(runs) { run in
                MapPolyline(coordinates: run.fixes.map(\.coordinate))
                    .stroke(selectedRun == nil || selectedRun == run.id ? .blue : .blue.opacity(0.3), lineWidth: 4)
            }
            ForEach(buddies) { buddy in
                if let point = buddy.location {
                    Annotation(buddy.name, coordinate: CLLocationCoordinate2D(latitude: point.latitude, longitude: point.longitude), anchor: .bottom) {
                        VStack(spacing: 2) {
                            Text(buddy.name).font(.caption.bold()).padding(4)
                                .foregroundStyle(.white).background(navy, in: Capsule())
                            Circle().fill(buddy.isStale ? Color.gray : Color.mint)
                                .overlay { Circle().strokeBorder(navy, lineWidth: 2) }
                                .frame(width: 14, height: 14)
                        }
                    }
                }
            }
        }.mapStyle(.standard(elevation: .realistic))
            .frame(height: 325).clipShape(.rect(cornerRadius: 14))
    }

    private func center(on coordinate: CLLocationCoordinate2D, span: Double = 0.025) {
        camera = .region(MKCoordinateRegion(center: coordinate,
            span: MKCoordinateSpan(latitudeDelta: span, longitudeDelta: span)))
    }
}

extension SkiFix {
    var coordinate: CLLocationCoordinate2D { CLLocationCoordinate2D(latitude: latitude, longitude: longitude) }
}
