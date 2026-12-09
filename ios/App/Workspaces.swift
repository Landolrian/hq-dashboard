import SwiftUI
import Security
import AVFoundation

struct Workspace: Codable, Identifiable {
    var id: String
    var name: String
    var workerURL: String
    var kind: String
}

final class Workspaces: ObservableObject {
    static let shared = Workspaces()
    @Published var items: [Workspace] = []
    @Published var activeID: String = ""
    @Published var showingSettings = false
    @Published var incomingCode = ""
    var active: Workspace? { items.first { $0.id == activeID } }
    private let defaults = UserDefaults.standard
    private init() {
        if let data = defaults.data(forKey: "workspaces"), let saved = try? JSONDecoder().decode([Workspace].self, from: data) {
            items = saved
            activeID = defaults.string(forKey: "activeWorkspace") ?? ""
            if !items.contains(where: { $0.id == activeID }) { activeID = items.first?.id ?? "" }
        } else if Keys.master() != nil {
            let w = Workspace(id: UUID().uuidString, name: "Mac", workerURL: Keys.defaultWorkerURL.absoluteString, kind: "mac")
            items = [w]; activeID = w.id; persist()
        } else { persist() }
    }
    func persist() {
        if let data = try? JSONEncoder().encode(items) { defaults.set(data, forKey: "workspaces") }
        defaults.set(activeID, forKey: "activeWorkspace")
    }
    func select(_ id: String) { activeID = id; persist(); if active?.kind == "mac" { AppDelegate.askForPush() } }
    func add(_ w: Workspace) { items.append(w); select(w.id) }
    func remove(_ w: Workspace) {
        if w.kind == "cloud" { deleteToken(w.id) }
        if w.kind == "mac" { Keys.removeMaster() }
        items.removeAll { $0.id == w.id }
        if activeID == w.id { activeID = items.first?.id ?? "" }
        persist()
    }
    func token(_ id: String) -> String? {
        let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "dashboard.cloud", kSecAttrAccount as String: id, kSecReturnData as String: true]
        var result: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &result) == errSecSuccess, let data = result as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }
    func deleteToken(_ id: String) {
        SecItemDelete([kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "dashboard.cloud", kSecAttrAccount as String: id] as CFDictionary)
    }
    func saveToken(_ value: String, id: String) throws {
        deleteToken(id)
        let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "dashboard.cloud", kSecAttrAccount as String: id, kSecValueData as String: Data(value.utf8), kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
        guard SecItemAdd(q as CFDictionary, nil) == errSecSuccess else { throw Msg("Could not save the session securely.") }
    }
    func pair(_ input: String) async throws {
        var code = input.trimmingCharacters(in: .whitespacesAndNewlines)
        var linkOrigin: URLComponents?
        if let u = URLComponents(string: code), u.scheme != nil {
            guard (u.scheme?.lowercased() == "hq" && u.host?.lowercased() == "pair") || u.scheme?.lowercased() == "https" else { throw Msg("Invalid pairing link.") }
            guard let c = u.queryItems?.first(where: { $0.name == "c" || $0.name == "code" })?.value else { throw Msg("The link needs a pairing code.") }
            if u.scheme?.lowercased() == "https" { linkOrigin = u }
            code = c
        }
        var b64 = code.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        b64 += String(repeating: "=", count: (4 - b64.count % 4) % 4)
        if let data = Data(base64Encoded: b64), let object = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any], let rawURL = object["u"] as? String, let secret = object["k"] as? String, !secret.isEmpty, let url = URL(string: rawURL), url.scheme?.lowercased() == "https", url.host != nil, url.user == nil, url.password == nil, (url.path.isEmpty || url.path == "/"), url.query == nil, url.fragment == nil {
            if let link = linkOrigin, (link.host?.lowercased() != url.host?.lowercased() || (link.port ?? 443) != (url.port ?? 443)) { throw Msg("The link and pairing code name different workers.") }
            var request = URLRequest(url: url.appendingPathComponent("api/pair"), timeoutInterval: 20)
            request.httpMethod = "POST"; request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONSerialization.data(withJSONObject: ["code": code, "name": "iPhone"])
            let (data, response) = try await URLSession.shared.data(for: request)
            let result = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
            guard (response as? HTTPURLResponse)?.statusCode == 200, let token = result["session"] as? String, !token.isEmpty else { throw Msg(result["error"] as? String ?? "Could not pair with the worker.") }
            let w = Workspace(id: UUID().uuidString, name: url.host ?? "Cloud", workerURL: url.absoluteString, kind: "cloud")
            try saveToken(token, id: w.id)
            await MainActor.run { self.add(w) }
        } else {
            guard !items.contains(where: { $0.kind == "mac" }) else { throw Msg("A Mac workspace is already paired on this phone.") }
            try await Keys.pair(code: code, workerURL: Keys.defaultWorkerURL)
            await MainActor.run { self.add(Workspace(id: UUID().uuidString, name: "Mac", workerURL: Keys.defaultWorkerURL.absoluteString, kind: "mac")) }
        }
    }
}

struct PairView: View {
    @ObservedObject var store: Workspaces
    @Environment(\.dismiss) var dismiss
    @State private var input = ""
    @State private var error = ""
    @State private var busy = false
    @State private var scanning = false
    var body: some View {
        NavigationStack {
            Form {
                Section("Connect a worker") {
                    Text("Paste a cloud pairing code or link, scan its QR code, or enter your Mac's 10-character code.")
                    TextField("Pairing code or link", text: $input, axis: .vertical).textInputAutocapitalization(.never).autocorrectionDisabled()
                    Button("Connect") { connect() }.disabled(busy || input.isEmpty)
                    Button("Scan QR code") { scanning = true }
                    if busy { ProgressView() }
                    if !error.isEmpty { Text(error).foregroundStyle(.red) }
                }
                Section { Button("Try the demo") { store.add(Workspace(id: UUID().uuidString, name: "Demo", workerURL: "", kind: "demo")); dismiss() } }
            }.navigationTitle("Add worker")
                .toolbar { if !store.items.isEmpty { Button("Done") { dismiss() } } }
                .sheet(isPresented: $scanning) { ScannerView { value in scanning = false; input = value; connect() } }
                .onAppear { if !store.incomingCode.isEmpty { input = store.incomingCode; store.incomingCode = ""; connect() } }
                .onChange(of: store.incomingCode) { _, value in if !value.isEmpty { input = value; store.incomingCode = ""; connect() } }
        }
    }
    func connect() {
        guard !busy else { return }; busy = true; error = ""
        Task { do { try await store.pair(input); busy = false; dismiss() } catch { self.error = error.localizedDescription; busy = false } }
    }
}

struct WorkspaceSettings: View {
    @ObservedObject var store: Workspaces
    @Environment(\.dismiss) var dismiss
    @State private var adding = false
    @State private var rename: Workspace?
    @State private var name = ""
    var body: some View {
        NavigationStack {
            List {
                Section("Workspaces") {
                    ForEach(store.items) { w in
                        HStack {
                            Button { store.select(w.id); dismiss() } label: {
                                VStack(alignment: .leading) { Text(w.name); Text(w.kind == "demo" ? "Demo" : w.workerURL).font(.caption).foregroundStyle(.secondary) }
                            }
                            Spacer()
                            if store.activeID == w.id { Image(systemName: "checkmark") }
                            Menu { Button("Rename") { name = w.name; rename = w }; Button("Remove", role: .destructive) { store.remove(w) } } label: { Image(systemName: "ellipsis.circle").padding(8) }
                        }
                    }
                    Button("Add worker") { adding = true }
                }
            }.navigationTitle("Settings").toolbar { Button("Done") { dismiss() } }
                .sheet(isPresented: $adding) { PairView(store: store) }
                .onAppear { if !store.incomingCode.isEmpty { adding = true } }
                .onChange(of: store.incomingCode) { _, value in if !value.isEmpty { adding = true } }
                .alert("Rename workspace", isPresented: Binding(get: { rename != nil }, set: { if !$0 { rename = nil } })) {
                    TextField("Name", text: $name)
                    Button("Save") { if let w = rename, let i = store.items.firstIndex(where: { $0.id == w.id }), !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { store.items[i].name = name.trimmingCharacters(in: .whitespacesAndNewlines); store.persist() }; rename = nil }
                    Button("Cancel", role: .cancel) { rename = nil }
                }
        }
    }
}

struct ScannerView: UIViewControllerRepresentable {
    var onCode: (String) -> Void
    func makeUIViewController(context: Context) -> ScannerController { let c = ScannerController(); c.onCode = onCode; return c }
    func updateUIViewController(_ controller: ScannerController, context: Context) {}
}
final class ScannerController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
    var onCode: ((String) -> Void)?
    private let session = AVCaptureSession()
    override func viewDidLoad() {
        super.viewDidLoad(); view.backgroundColor = .black
        let close = UIButton(type: .system); close.setTitle("Cancel", for: .normal); close.addTarget(self, action: #selector(cancel), for: .touchUpInside)
        close.frame = CGRect(x: 20, y: 50, width: 80, height: 44); view.addSubview(close)
        AVCaptureDevice.requestAccess(for: .video) { granted in DispatchQueue.main.async {
            guard granted, let camera = AVCaptureDevice.default(for: .video), let input = try? AVCaptureDeviceInput(device: camera), self.session.canAddInput(input) else { self.showError(); return }
            self.session.addInput(input); let output = AVCaptureMetadataOutput()
            guard self.session.canAddOutput(output) else { self.showError(); return }
            self.session.addOutput(output); output.setMetadataObjectsDelegate(self, queue: .main); output.metadataObjectTypes = [.qr]
            let preview = AVCaptureVideoPreviewLayer(session: self.session); preview.videoGravity = .resizeAspectFill; preview.frame = self.view.bounds; self.view.layer.insertSublayer(preview, at: 0)
            DispatchQueue.global(qos: .userInitiated).async { self.session.startRunning() }
        } }
    }
    func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput objects: [AVMetadataObject], from connection: AVCaptureConnection) {
        guard let code = (objects.first as? AVMetadataMachineReadableCodeObject)?.stringValue else { return }
        let callback = onCode; onCode = nil; guard callback != nil else { return }; session.stopRunning(); callback?(code)
    }
    override func viewWillDisappear(_ animated: Bool) { super.viewWillDisappear(animated); if session.isRunning { DispatchQueue.global(qos: .userInitiated).async { self.session.stopRunning() } } }
    @objc private func cancel() { dismiss(animated: true) }
    private func showError() { let a = UIAlertController(title: "Camera unavailable", message: "Allow camera access in Settings to scan a pairing code.", preferredStyle: .alert); a.addAction(UIAlertAction(title: "OK", style: .default) { _ in self.dismiss(animated: true) }); present(a, animated: true) }
}
