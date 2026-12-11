import React
import React_RCTAppDelegate
import ReactAppDependencyProvider
import UIKit

// Research-only visual marker for native touch delivery; it does not intercept input.
final class TouchMarkerWindow: UIWindow {
  private let marker = UIView(frame: CGRect(x: 8, y: 70, width: 28, height: 28))
  private var hideWork: DispatchWorkItem?
  override func sendEvent(_ event: UIEvent) {
    if event.allTouches?.contains(where: { $0.phase == .began }) == true {
      marker.backgroundColor = .red
      marker.isUserInteractionEnabled = false
      addSubview(marker)
      hideWork?.cancel()
      let work = DispatchWorkItem { [weak self] in self?.marker.removeFromSuperview() }
      hideWork = work
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.8, execute: work)
    }
    super.sendEvent(event)
  }
}

class SceneDelegate: RCTDefaultReactNativeFactoryDelegate, UIWindowSceneDelegate {
  var window: UIWindow?
  var reactNativeFactory: RCTReactNativeFactory?

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene else {
      return
    }

    dependencyProvider = RCTAppDependencyProvider()
    reactNativeFactory = RCTReactNativeFactory(delegate: self)
    window = TouchMarkerWindow(windowScene: windowScene)

    #if DEBUG
    let devMenuConfiguration = RCTDevMenuConfiguration(
      devMenuEnabled: true,
      shakeGestureEnabled: true,
      keyboardShortcutsEnabled: true
    )
    reactNativeFactory?.devMenuConfiguration = devMenuConfiguration
    #endif

    var initialProperties: [String: Any] = ["simulator": false]
    #if targetEnvironment(simulator)
    initialProperties["simulator"] = true
    if let config = ProcessInfo.processInfo.environment["PERFORMANCE_GATE_CONFIG"] {
      initialProperties["gateConfig"] = config
    }
    #endif

    reactNativeFactory?.startReactNative(
      withModuleName: "PerformanceLab",
      in: window,
      initialProperties: initialProperties,
      connectionOptions: connectionOptions
    )


  }

  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    RCTLinkingManager.scene(scene, openURLContexts: URLContexts)
  }

  func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    RCTLinkingManager.scene(scene, continue: userActivity)
  }

  override func bundleURL() -> URL? {
    #if DEBUG
    RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: "index")
    #else
    Bundle.main.url(forResource: "main", withExtension: "jsbundle")
    #endif
  }
}
