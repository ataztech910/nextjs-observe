import UIKit

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
  static var launchUptimeMs: Double = 0
  static var launchEpochMs: Double = 0
  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    AppDelegate.launchUptimeMs = ProcessInfo.processInfo.systemUptime * 1000
    AppDelegate.launchEpochMs = Date().timeIntervalSince1970 * 1000
    return true
  }
}
