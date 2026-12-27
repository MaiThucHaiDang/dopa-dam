import ActivityKit
import Foundation
import DopaDamCore

/// The Live Activity of a visit (lock screen and Dynamic Island). Everything here may fail quietly: the
/// notifications stay.
enum LiveVisit {
    static func start(_ visit: Visit) {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        end { AppName.key($0.app) == AppName.key(visit.app) }
        let endsAt = Date(timeIntervalSince1970: Double(visit.endsAt) / 1000)
        let attributes = DamActivityAttributes(
            app: visit.app, startedAt: Date(timeIntervalSince1970: Double(visit.startedAt) / 1000), endsAt: endsAt)
        _ = try? Activity.request(
            attributes: attributes,
            content: ActivityContent(state: DamActivityAttributes.ContentState(), staleDate: endsAt),
            pushType: nil)
    }

    /// Ends the activities that exist now and match.
    static func end(where matches: (DamActivityAttributes) -> Bool) {
        let old = Activity<DamActivityAttributes>.activities.filter { matches($0.attributes) }
        for activity in old {
            Task { await activity.end(nil, dismissalPolicy: .immediate) }
        }
    }

    /// Removes those whose time is over.
    static func tidy() {
        let now = Date()
        end { $0.endsAt <= now }
    }
}
