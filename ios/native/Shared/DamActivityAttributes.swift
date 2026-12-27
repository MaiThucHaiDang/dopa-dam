import ActivityKit
import Foundation

/// The Live Activity of one visit: everything is fixed when it starts, the countdown runs by itself.
struct DamActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {}

    var app: String
    var startedAt: Date
    var endsAt: Date
}
