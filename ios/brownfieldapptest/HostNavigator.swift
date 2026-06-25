import UIKit

/// Host-agnostic navigation seam — the iOS twin of `HostNavigator.kt` in the AAR.
///
/// The packaged framework (this target) can't reference the host app's screens,
/// so the `HostNavigation` TurboModule forwards route names here and the **host**
/// fulfils them by setting `handler`. Keeps the framework reusable across hosts.
///
/// Mirrors the Android `object HostNavigator { var handler; fun dispatch() }`.
@objc public class HostNavigator: NSObject {
  @objc public static let shared = HostNavigator()

  /// Set by the host. Receives the `UINavigationController` the module located
  /// (the one currently presenting the RN surface) plus the requested route.
  public var handler: ((UINavigationController?, String) -> Void)?

  private override init() { super.init() }

  /// Called by `HostNavigationModule` on the main thread when JS calls `navigate(route)`.
  @objc public func dispatch(_ navigationController: UINavigationController?, route: String) {
    handler?(navigationController, route)
  }
}
