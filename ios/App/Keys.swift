import Foundation
import CryptoKit
import Security

/// The phone's secret. Pairing puts a 32-byte master key in the Keychain (this device only).
/// readKey  = HMAC(master, "read")  signs requests to the mailbox worker (the worker knows it).
/// cmdKey   = HMAC(master, "cmd")   signs commands; only the Mac can check them (the worker never sees it).
enum Keys {
    static let service = "dashboard.master"
    static var defaultWorkerURL: URL { URL(string: Bundle.main.object(forInfoDictionaryKey: "DashWorkerURL") as? String ?? "")! }
    static var workerURL: URL { Workspaces.shared.active.flatMap { URL(string: $0.workerURL) } ?? defaultWorkerURL }
    static var sharedGroup: String { Bundle.main.object(forInfoDictionaryKey: "DashKeychainGroup") as? String ?? "" }

    static func master() -> Data? {
        let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
                                kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
        var out: AnyObject?
        if SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess { return out as? Data }
        #if DEBUG
        return UserDefaults.standard.data(forKey: "debugMaster")   // unsigned simulator builds have no Keychain
        #else
        return nil
        #endif
    }
    static func saveMaster(_ d: Data) {
        let base: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service]
        SecItemDelete(base as CFDictionary)
        var add = base
        add[kSecValueData as String] = d
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let st = SecItemAdd(add as CFDictionary, nil)
        #if DEBUG
        if st != errSecSuccess { UserDefaults.standard.set(d, forKey: "debugMaster") }
        #endif
        _ = st
        // The widget only gets the read key (it can read numbers, never send commands), through a shared Keychain group.
        let rb: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "dashboard.read", kSecAttrAccessGroup as String: sharedGroup]
        SecItemDelete(rb as CFDictionary)
        var ra = rb; ra[kSecValueData as String] = Data(hex(derive(d, "read")).utf8)
        ra[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(ra as CFDictionary, nil)
    }
    static func removeMaster() {
        SecItemDelete([kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service] as CFDictionary)
        SecItemDelete([kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "dashboard.read", kSecAttrAccessGroup as String: sharedGroup] as CFDictionary)
        #if DEBUG
        UserDefaults.standard.removeObject(forKey: "debugMaster")
        #endif
    }
    static func derive(_ master: Data, _ label: String) -> Data {
        Data(HMAC<SHA256>.authenticationCode(for: Data(label.utf8), using: SymmetricKey(data: master)))
    }
    static func hex(_ d: Data) -> String { d.map { String(format: "%02x", $0) }.joined() }
    static func hmacHex(_ key: Data, _ msg: String) -> String {
        hex(Data(HMAC<SHA256>.authenticationCode(for: Data(msg.utf8), using: SymmetricKey(data: key))))
    }

    /// Signed request to the worker. `path` may include a query; only the path part is signed.
    static func request(_ pathAndQuery: String, method: String = "GET", body: Any? = nil, readKeyHex: String? = nil, workerURL: URL? = nil) -> URLRequest? {
        let rk: Data
        if let h = readKeyHex { rk = Data(hexString: h) } else if let m = master() { rk = derive(m, "read") } else { return nil }
        guard let url = URL(string: pathAndQuery, relativeTo: workerURL ?? self.workerURL) else { return nil }
        var r = URLRequest(url: url, timeoutInterval: 20)
        r.httpMethod = method
        let ts = String(Int64(Date().timeIntervalSince1970 * 1000))
        r.setValue(ts, forHTTPHeaderField: "x-ts")
        r.setValue(hmacHex(rk, "\(ts)\n\(method)\n\(url.path)"), forHTTPHeaderField: "x-sig")
        if let b = body { r.httpBody = try? JSONSerialization.data(withJSONObject: b); r.setValue("application/json", forHTTPHeaderField: "content-type") }
        return r
    }

    /// One-time pairing: fetch the Mac's encrypted blob with the code, decrypt it here.
    static func pair(code raw: String, workerURL: URL = Keys.defaultWorkerURL) async throws {
        let map: [Character: Character] = ["I": "1", "L": "1", "O": "0", "U": "V"]
        let code = String(raw.uppercased().compactMap { c -> Character? in
            let c2 = map[c] ?? c; return "0123456789ABCDEFGHJKMNPQRSTVWXYZ".contains(c2) ? c2 : nil })
        guard code.count == 10 else { throw Msg("The code has 10 letters and numbers.") }
        let codeId = String(hex(Data(SHA256.hash(data: Data("pair:\(code)".utf8)))).prefix(32))
        var r = URLRequest(url: URL(string: "/api/pair", relativeTo: workerURL)!, timeoutInterval: 20)
        r.httpMethod = "POST"; r.setValue("application/json", forHTTPHeaderField: "content-type")
        r.httpBody = try JSONSerialization.data(withJSONObject: ["codeId": codeId])
        let (data, resp) = try await URLSession.shared.data(for: r)
        let j = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
        guard (resp as? HTTPURLResponse)?.statusCode == 200, let b64 = j["blob"] as? String, let blob = Data(base64Encoded: b64)
        else { throw Msg(j["error"] as? String ?? "Could not reach the mailbox.") }
        let key = HKDF<SHA256>.deriveKey(inputKeyMaterial: SymmetricKey(data: Data(code.utf8)), salt: Data("phone-dashboard-pair".utf8),
                                         info: Data("v1".utf8), outputByteCount: 32)
        let master = try AES.GCM.open(try AES.GCM.SealedBox(combined: blob), using: key)
        saveMaster(master)
        guard let hello = request("/api/hello", method: "POST", body: ["name": "iPhone"], workerURL: workerURL) else { throw Msg("Key not saved.") }
        let (_, hr) = try await URLSession.shared.data(for: hello)
        guard (hr as? HTTPURLResponse)?.statusCode == 200 else { throw Msg("The mailbox did not accept this phone.") }
    }

    /// Build + sign a command for the Mac.
    static func signedCommand(kind: String, args: [String: Any]) throws -> (id: String, body: [String: Any]) {
        guard let m = master() else { throw Msg("This phone is not paired.") }
        let id = UUID().uuidString.lowercased()
        let cmd: [String: Any] = ["id": id, "ts": Int64(Date().timeIntervalSince1970 * 1000), "kind": kind, "args": args]
        let s = String(data: try JSONSerialization.data(withJSONObject: cmd, options: [.sortedKeys]), encoding: .utf8)!
        return (id, ["cmd": s, "sig": hmacHex(derive(m, "cmd"), s)])
    }
}

struct Msg: LocalizedError { let text: String; init(_ t: String) { text = t }; var errorDescription: String? { text } }

extension Data {
    init(hexString h: String) {
        var d = Data(); var i = h.startIndex
        while i < h.endIndex, let j = h.index(i, offsetBy: 2, limitedBy: h.endIndex), let b = UInt8(h[i..<j], radix: 16) { d.append(b); i = j }
        self = d
    }
}
