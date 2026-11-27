import UIKit
import Capacitor
#if canImport(AppIntents)
import AppIntents
#endif

/// Hands an in-app destination to the web app exactly like an `iluase://` link,
/// so quick actions, Siri and Spotlight all go through lib/native/links.ts
/// (which only ever opens allowed in-app paths).
enum AppRoute {
    static func open(_ path: String) {
        guard let url = URL(string: "iluase://\(path)") else { return }
        DispatchQueue.main.async {
            _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, open: url, options: [:])
        }
    }
}

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?
    /// A Home Screen quick action that launched the app from cold, handled once it's active.
    private var launchShortcut: UIApplicationShortcutItem?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        if let item = launchOptions?[.shortcutItem] as? UIApplicationShortcutItem {
            launchShortcut = item
            return false // handled in applicationDidBecomeActive, so performActionFor isn't also called
        }
        return true
    }

    /// Home Screen quick actions (Info.plist UIApplicationShortcutItems), app already running.
    func application(_ application: UIApplication, performActionFor shortcutItem: UIApplicationShortcutItem, completionHandler: @escaping (Bool) -> Void) {
        completionHandler(handle(shortcutItem))
    }

    @discardableResult
    private func handle(_ item: UIApplicationShortcutItem) -> Bool {
        guard let path = item.userInfo?["path"] as? String else { return false }
        AppRoute.open(path)
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        if let item = launchShortcut {
            launchShortcut = nil
            handle(item)
        }
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        // Called when the app was launched with a url. Feel free to add additional processing here,
        // but if you want the App API to support tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        // Called when the app was launched with an activity, including Universal Links.
        // Feel free to add additional processing here, but if you want the App API to support
        // tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }

}

#if canImport(AppIntents)
// MARK: - Siri, Shortcuts, Spotlight and the Action Button (iOS 16+, audit WG-06)

@available(iOS 16.0, *)
struct OpenCalendarIntent: AppIntent {
    static var title: LocalizedStringResource = "Open my calendar"
    static var openAppWhenRun = true
    func perform() async throws -> some IntentResult { AppRoute.open("app/calendar"); return .result() }
}

@available(iOS 16.0, *)
struct OpenExploreIntent: AppIntent {
    static var title: LocalizedStringResource = "Explore Ìlú Àṣẹ"
    static var openAppWhenRun = true
    func perform() async throws -> some IntentResult { AppRoute.open("app/explore"); return .result() }
}

@available(iOS 16.0, *)
struct OpenForumIntent: AppIntent {
    static var title: LocalizedStringResource = "Open the forum"
    static var openAppWhenRun = true
    func perform() async throws -> some IntentResult { AppRoute.open("forum"); return .result() }
}

@available(iOS 16.0, *)
struct IluAseShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: OpenCalendarIntent(), phrases: ["Open my calendar in \(.applicationName)", "What's next in \(.applicationName)"], shortTitle: "Calendar", systemImageName: "calendar")
        AppShortcut(intent: OpenExploreIntent(), phrases: ["Explore \(.applicationName)"], shortTitle: "Explore", systemImageName: "safari")
        AppShortcut(intent: OpenForumIntent(), phrases: ["Open the forum in \(.applicationName)"], shortTitle: "Forum", systemImageName: "bubble.left.and.bubble.right")
    }
}
#endif
