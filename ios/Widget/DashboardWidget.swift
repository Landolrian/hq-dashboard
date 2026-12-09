import WidgetKit
import SwiftUI
import CryptoKit
import Security

struct Snap: TimelineEntry { let date: Date; let players: Int; let moneyCents: Int; let waiting: Int; let stale: Bool }

private let group = Bundle.main.object(forInfoDictionaryKey: "DashKeychainGroup") as? String ?? ""
private func readKey() -> String? {
    let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "dashboard.read",
                            kSecAttrAccessGroup as String: group, kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
    var out: AnyObject?
    guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return nil }
    return String(data: d, encoding: .utf8)
}
private let worker = Bundle.main.object(forInfoDictionaryKey: "DashWorkerURL") as? String ?? ""

struct Provider: TimelineProvider {
    var d: UserDefaults { .standard }
    func cached() -> Snap {
        let at = d.double(forKey: "w.at")
        return Snap(date: .now, players: d.integer(forKey: "w.players"), moneyCents: d.object(forKey: "w.money") as? Int ?? -1,
                    waiting: d.integer(forKey: "w.waiting"), stale: at == 0 || Date().timeIntervalSince1970 - at > 3600)
    }
    func placeholder(in c: Context) -> Snap { Snap(date: .now, players: 1284, moneyCents: 4600, waiting: 2, stale: false) }
    func getSnapshot(in c: Context, completion: @escaping (Snap) -> Void) { completion(c.isPreview ? placeholder(in: c) : cached()) }
    func getTimeline(in c: Context, completion: @escaping (Timeline<Snap>) -> Void) {
        let next = Date().addingTimeInterval(15 * 60)
        guard let rk = readKey(), let url = URL(string: worker + "/api/widget") else {
            completion(Timeline(entries: [cached()], policy: .after(next))); return
        }
        var r = URLRequest(url: url, timeoutInterval: 15)
        let ts = String(Int64(Date().timeIntervalSince1970 * 1000))
        let key = SymmetricKey(data: Data(hex: rk))
        let sig = HMAC<SHA256>.authenticationCode(for: Data("\(ts)\nGET\n/api/widget".utf8), using: key).map { String(format: "%02x", $0) }.joined()
        r.setValue(ts, forHTTPHeaderField: "x-ts"); r.setValue(sig, forHTTPHeaderField: "x-sig")
        URLSession.shared.dataTask(with: r) { data, resp, _ in
            if (resp as? HTTPURLResponse)?.statusCode == 200, let data, let j = try? JSONSerialization.jsonObject(with: data) as? [String: Any], j["players"] != nil {
                d.set(j["players"] as? Int ?? 0, forKey: "w.players")
                d.set(j["moneyCents"] as? Int ?? -1, forKey: "w.money")
                d.set(j["waiting"] as? Int ?? 0, forKey: "w.waiting")
                d.set(Date().timeIntervalSince1970, forKey: "w.at")
            }
            completion(Timeline(entries: [cached()], policy: .after(next)))
        }.resume()
    }
}

extension Data {
    init(hex: String) {
        var d = Data(); var i = hex.startIndex
        while i < hex.endIndex, let j = hex.index(i, offsetBy: 2, limitedBy: hex.endIndex), let b = UInt8(hex[i..<j], radix: 16) { d.append(b); i = j }
        self = d
    }
}

private let ink = Color(red: 0.93, green: 0.94, blue: 0.96), dim = Color(red: 0.49, green: 0.51, blue: 0.59)
private let moneyC = Color(red: 0.78, green: 1, blue: 0.35), waitC = Color(red: 1, green: 0.71, blue: 0.28)
private let bg = Color(red: 12/255, green: 13/255, blue: 19/255)

struct WidgetView: View {
    var e: Snap
    @Environment(\.widgetFamily) var fam
    var money: String { e.moneyCents < 0 ? "–" : e.moneyCents % 100 == 0 ? "$\(e.moneyCents / 100)" : String(format: "$%.2f", Double(e.moneyCents) / 100) }
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(e.stale ? "TODAY · OLD" : "TODAY").font(.system(size: 11, weight: .medium)).tracking(1.2).foregroundStyle(dim)
            Spacer(minLength: 4)
            Text(e.players.formatted()).font(.system(size: fam == .systemSmall ? 36 : 44, weight: .heavy)).tracking(-1.2)
                .foregroundStyle(ink).minimumScaleFactor(0.5).lineLimit(1)
            Text("players").font(.system(size: 13)).foregroundStyle(dim)
            Spacer(minLength: 6)
            HStack(spacing: 6) {
                Text(money).font(.system(size: 15, weight: .bold)).foregroundStyle(moneyC).shadow(color: moneyC.opacity(0.4), radius: 6)
                Spacer(minLength: 2)
                if e.waiting > 0 {
                    Circle().fill(waitC).frame(width: 9, height: 9).shadow(color: waitC, radius: 4)
                    Text(fam == .systemSmall ? "\(e.waiting) need you" : "\(e.waiting) waiting on you").font(.system(size: 13, weight: .bold)).foregroundStyle(waitC).lineLimit(1)
                } else {
                    Text("all clear").font(.system(size: 13, weight: .medium)).foregroundStyle(dim)
                }
            }
        }
        .containerBackground(bg, for: .widget)
    }
}

@main
struct DashboardWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "today", provider: Provider()) { WidgetView(e: $0) }
            .configurationDisplayName("Today").description("Players, money and windows waiting on you.")
            .supportedFamilies([.systemSmall, .systemMedium])
    }
}
