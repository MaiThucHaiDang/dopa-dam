import UIKit

/// The two things the app asks of the system besides drawing.
enum SystemActions {
    /// Sends DopaDam to the background, which shows the Home screen. iOS has no public call for this; sending
    /// `suspend` to the application is the usual way and may stop working in a future iOS.
    @MainActor
    static func goHome() {
        _ = UIApplication.shared.perform(#selector(URLSessionTask.suspend))
    }

    /// Opens another app by its URL scheme, by `orElse` when no app answers to the first. Does nothing when the
    /// string is not a URL.
    @MainActor
    static func open(urlString: String, orElse other: String? = nil) {
        guard let url = URL(string: urlString) else { return }
        Task { @MainActor in
            if await UIApplication.shared.open(url) { return }
            if let other, let second = URL(string: other) { _ = await UIApplication.shared.open(second) }
        }
    }

    @MainActor
    static func dismissKeyboard() {
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
    }
}
