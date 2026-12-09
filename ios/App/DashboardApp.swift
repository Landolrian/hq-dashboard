import SwiftUI
import LocalAuthentication
import UserNotifications
import WidgetKit

@main
struct DashboardApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) var delegate
    @StateObject var lock = Lock()
    @StateObject var workspaces = Workspaces.shared
    @Environment(\.scenePhase) var phase

    var body: some Scene {
        WindowGroup {
            ZStack {
                Color(red: 7/255, green: 8/255, blue: 12/255).ignoresSafeArea()
                if let workspace = workspaces.active {
                    WebShell(workspace: workspace).id(workspace.id).ignoresSafeArea()
                    VStack { HStack { Spacer(); Button { workspaces.showingSettings = true } label: { Image(systemName: "square.grid.2x2").padding(10).background(.black.opacity(0.7)).clipShape(Circle()) }.accessibilityLabel("Workspace settings") }; Spacer() }.padding(.trailing, 12).padding(.top, 4)
                } else { PairView(store: workspaces) }
                if lock.locked { LockView(lock: lock) }
            }
            .preferredColorScheme(.dark)
            .onAppear { lock.unlock() }
            .sheet(isPresented: $workspaces.showingSettings) { WorkspaceSettings(store: workspaces) }
            .onOpenURL { url in
                guard url.scheme?.lowercased() == "hq", url.host?.lowercased() == "pair" else { return }
                workspaces.incomingCode = url.absoluteString
                if workspaces.active != nil { workspaces.showingSettings = false; DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { workspaces.showingSettings = true } }
            }
        }
        .onChange(of: phase) { _, p in
            if p == .background { lock.leftAt = Date() }
            if p == .active {
                if let t = lock.leftAt, Date().timeIntervalSince(t) > 60 {
                    WebShell.current?.browser?.dismiss(animated: false)
                    WebShell.unlocked = false
                    lock.locked = true; lock.unlock()
                }
                lock.leftAt = nil
                WebShell.current?.resume()
            }
        }
    }
}

/// Face ID (or the phone passcode) before anything shows.
final class Lock: ObservableObject {
    @Published var locked = true
    @Published var error = ""
    var leftAt: Date?
    func unlock() {
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("-uitestSkipLock") { didUnlock(); return }   // simulator tap-through only; not in release builds
        #endif
        let ctx = LAContext(); var err: NSError?
        guard ctx.canEvaluatePolicy(.deviceOwnerAuthentication, error: &err) else {
            // No passcode at all on this device (simulator): nothing to protect with.
            if (err as? LAError)?.code == .passcodeNotSet { didUnlock() } else { error = err?.localizedDescription ?? "" }
            return
        }
        ctx.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "Unlock your dashboard") { ok, e in
            DispatchQueue.main.async { if ok { self.didUnlock() } else { self.error = e?.localizedDescription ?? "" } }
        }
    }
    private func didUnlock() {
        locked = false; error = ""
        WebShell.unlocked = true
        WebShell.current?.flushTargets()
    }
    static func confirm(_ reason: String) async -> Bool {
        let ctx = LAContext(); var err: NSError?
        guard ctx.canEvaluatePolicy(.deviceOwnerAuthentication, error: &err) else { return (err as? LAError)?.code == .passcodeNotSet }
        return (try? await ctx.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason)) ?? false
    }
}

struct LockView: View {
    @ObservedObject var lock: Lock
    var body: some View {
        ZStack {
            Color(red: 7/255, green: 8/255, blue: 12/255).ignoresSafeArea()
            VStack(spacing: 18) {
                Image(systemName: "faceid").font(.system(size: 54, weight: .light)).foregroundStyle(.white)
                Text("Locked").font(.system(size: 28, weight: .bold)).foregroundStyle(.white)
                if !lock.error.isEmpty { Text(lock.error).font(.footnote).foregroundStyle(.gray).multilineTextAlignment(.center).padding(.horizontal, 40) }
                Button { lock.unlock() } label: {
                    Text("Unlock").font(.system(size: 17, weight: .bold)).foregroundStyle(.black)
                        .padding(.horizontal, 34).padding(.vertical, 13).background(Capsule().fill(Color(white: 0.93)))
                }
            }
        }
    }
}

final class AppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(_ app: UIApplication, didFinishLaunchingWithOptions o: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        let yes = UNNotificationAction(identifier: "YES", title: "Yes", options: [.authenticationRequired])
        let open = UNNotificationAction(identifier: "OPEN", title: "Open", options: [.foreground])
        UNUserNotificationCenter.current().setNotificationCategories([
            UNNotificationCategory(identifier: "WAITING", actions: [yes, open], intentIdentifiers: []),
            UNNotificationCategory(identifier: "SALE", actions: [open], intentIdentifiers: []),
            UNNotificationCategory(identifier: "SHOW", actions: [open], intentIdentifiers: [])
        ])
        if Keys.master() != nil { AppDelegate.askForPush() }
        return true
    }
    static func askForPush() {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { ok, _ in
            if ok { DispatchQueue.main.async { UIApplication.shared.registerForRemoteNotifications() } }
        }
    }
    func application(_ app: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data) {
        #if DEBUG
        let sandbox = true
        #else
        let sandbox = false
        #endif
        guard Workspaces.shared.active?.kind == "mac", let r = Keys.request("/api/push/register", method: "POST", body: ["token": Keys.hex(token), "sandbox": sandbox]) else { return }
        URLSession.shared.dataTask(with: r).resume()
    }
    func userNotificationCenter(_ c: UNUserNotificationCenter, willPresent n: UNNotification) async -> UNNotificationPresentationOptions {
        // App open: a sale plays the big in-app celebration instead of a banner.
        if n.request.content.userInfo["kind"] as? String == "sale" {
            await MainActor.run { WebShell.current?.resume() }
            return []
        }
        return [.banner, .sound]
    }
    func userNotificationCenter(_ c: UNUserNotificationCenter, didReceive r: UNNotificationResponse) async {
        let info = r.notification.request.content.userInfo
        guard let target = info["target"] as? [String: Any] else { return }
        if r.actionIdentifier == "YES" {
            guard Workspaces.shared.active?.kind == "mac", info["kind"] as? String == "waiting", let win = target["win"] as? String, !win.isEmpty else { return }
            let task = Task {
                guard let (_, body) = try? Keys.signedCommand(kind: "answer", args: ["win": win, "answer": "yes"]),
                      let request = Keys.request("/api/cmd", method: "POST", body: body) else { return }
                _ = try? await URLSession.shared.data(for: request)
            }
            let background = await MainActor.run {
                UIApplication.shared.beginBackgroundTask(withName: "Answer notification") { task.cancel() }
            }
            await task.value
            await MainActor.run {
                if background != .invalid { UIApplication.shared.endBackgroundTask(background) }
            }
        } else if r.actionIdentifier == UNNotificationDefaultActionIdentifier || r.actionIdentifier == "OPEN" {
            await MainActor.run { WebShell.openTarget(target) }
        }
    }
}
