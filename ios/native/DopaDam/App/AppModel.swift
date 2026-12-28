import Foundation
import Observation
import UIKit
import DopaDamCore

enum AppTab: Hashable {
    case dam, guardList, focus, stats, me
}

/// The pages pushed from "Tôi".
enum MeRoute: Hashable {
    case badges, friction, effects, guide, data, about
}

/// The one observable model of the app. It owns the screen state (tab, warning, confirmation, error) and goes
/// through `StateAccess` for every change of the stored state, so the rules all live in DopaDamCore.
@MainActor
@Observable
final class AppModel {
    static let shared = AppModel()

    /// The stored state as of the last reload or change.
    private(set) var state: AppState = StateAccess.load()
    /// The warning screen, or nil when the tabs show.
    private(set) var flow: WarningFlow?
    var selectedTab: AppTab = .dam
    var mePath: [MeRoute] = []
    /// The wall on its way out, and since when.
    private(set) var opening: Opening?
    private(set) var openedAt: Date?
    /// The "Vỡ đập!" screen, when a visit has ended.
    private(set) var timeUp: Visit?
    /// The introduction was asked for again from the settings.
    var replayIntro = false
    /// The change waiting for the confirmation sheet.
    private(set) var pendingChange: StateChange?
    private(set) var confirmGate: ConfirmGate?
    /// A message for the alert, in Vietnamese.
    var errorMessage: String?
    private(set) var permission: NotificationPermission = .notAsked

    private init() {}

    private var now: Int64 { nowMs() }
    private var tz: Int { deviceTzOffset(at: nowMs()) }

    /// False with the in-app switch off or the system's Reduce Motion: scenes then show their final state.
    var motionAllowed: Bool {
        #if DEBUG
        if DebugLaunch.still { return false }
        #endif
        return state.prefs.motion && !UIAccessibility.isReduceMotionEnabled
    }

    // MARK: State

    #if DEBUG
    /// The launch hooks write the file directly.
    func reload() { state = StateAccess.load() }
    #endif

    /// Runs one core operation on the stored state and refreshes `state`.
    @discardableResult
    private func mutate<T>(_ body: (inout AppState) -> T) -> T? {
        let result = StateAccess.update(body)
        state = StateAccess.load()
        return result
    }

    /// Called when the app becomes active: reads the file again (the intents may have changed it), tidies old
    /// data, and shows an undecided warning that is still fresh.
    func sceneDidBecomeActive() {
        let t = now
        let zone = deviceTzOffset(at: t)
        let result: WarningContext?? = mutate { (s: inout AppState) -> WarningContext? in
            s.closeBooks(now: t, tz: zone)
            s.prune(now: t, tz: zone)
            return s.resumeWarning(now: t, tz: zone)
        }
        let resumed: WarningContext? = result ?? nil
        if flow == nil, let context = resumed {
            cancelPendingChange()
            flow = WarningFlow(context: context)
        }
        LiveVisit.tidy()
        checkTimeUp()
        Task { self.permission = await Notifier.permission() }
    }

    /// Called when the app goes to the background: a question nobody answered counts as Thoát, and the warning
    /// screen is put away so the tabs show next time. A running activity stays: the phone locks while the user is
    /// doing push-ups.
    func sceneDidEnterBackground() {
        guard let current = flow else { return }
        if case .activity = current.phase { return }
        if current.isUndecided {
            let t = now
            mutate { $0.autoExit(eventId: current.context.eventId, now: t) }
        }
        flow = nil
        opening = nil
        openedAt = nil
    }

    // MARK: Time up

    /// Shows the "Vỡ đập!" screen once for a visit that has ended. A question on screen comes first.
    func checkTimeUp() {
        let t = now
        guard flow == nil, timeUp == nil, let visit = state.endedVisit(now: t) else { return }
        mutate { $0.markEndedVisitsSeen(now: t) }
        LiveVisit.tidy()
        replayIntro = false
        cancelPendingChange()
        SystemActions.dismissKeyboard()
        timeUp = visit
    }

    func finishTimeUp(goHome: Bool) {
        timeUp = nil
        if goHome { SystemActions.goHome() }
    }

    /// "Đóng" on an open visit: the app asks again from now on.
    func closeGate(app: String) {
        mutate { $0.closeGate(app: app) }
        Notifier.cancel(identifiers: NotificationIds.visit(app: app))
        LiveVisit.end { AppName.key($0.app) == AppName.key(app) }
    }

    // MARK: Preferences

    func setPrefs(_ prefs: DamPrefs) {
        mutate { $0.prefs = prefs }
        if !prefs.liveActivity { LiveVisit.end { _ in true } }
    }

    /// The budget chosen in the introduction. Before there is any history it needs no confirmation.
    func setFirstBudget(_ minutes: Int) {
        var wanted = state.settings
        guard wanted.budgetMinutes != minutes else { return }
        wanted.budgetMinutes = minutes
        run(.settings(wanted), confirmed: !state.onboarded && state.events.isEmpty)
    }

    func finishIntro() {
        mutate { $0.onboarded = true }
        replayIntro = false
    }

    // MARK: Warning

    /// `ShowWarningIntent`: records the warning for `app` and shows its screen.
    func presentWarning(app: String) {
        let t = now
        let zone = deviceTzOffset(at: t)
        if let current = flow, current.isUndecided {
            mutate { $0.autoExit(eventId: current.context.eventId, now: t) }
        }
        // Asking again replaces an earlier "time is up" that nobody looked at.
        mutate { $0.markEndedVisitsSeen(now: t) }
        LiveVisit.tidy()
        cancelPendingChange()
        timeUp = nil
        replayIntro = false
        opening = nil
        openedAt = nil
        SystemActions.dismissKeyboard()
        let outcome = mutate { $0.recordWarning(app: app, now: t, tz: zone) }
        switch outcome {
        case .some(.success(let context)):
            flow = WarningFlow(context: context)
        case .some(.failure(let error)):
            flow = nil
            errorMessage = error.message
        case .none:
            flow = nil
            errorMessage = AppWording.errorSaving
        }
    }

    private func refreshFlow() {
        guard var current = flow else { return }
        if let context = state.warningContext(eventId: current.context.eventId, now: now, tz: tz) {
            current.apply(context: context)
            flow = current
        }
    }

    /// "Thoát": the decision is stored at once, the wall lifts, then the app steps aside to the Home screen.
    func exitWarning() {
        guard let current = flow, opening == nil else { return }
        let t = now
        let zone = deviceTzOffset(at: t)
        let result = mutate { $0.decide(eventId: current.context.eventId, choice: .exit, now: t, tz: zone) }
        guard handle(result) else { return }
        open(.lift, eventId: current.context.eventId, lasting: openingSeconds) {
            SystemActions.goHome()
        }
    }

    /// Plays the way out of the wall, then shows the result and runs `then`.
    private func open(_ way: Opening, eventId: String, lasting seconds: Double, then: @escaping () -> Void) {
        opening = way
        openedAt = Date()
        let wait = motionAllowed ? seconds : 0
        Task {
            if wait > 0 { try? await Task.sleep(for: .seconds(wait)) }
            guard self.flow?.context.eventId == eventId else { return }
            self.refreshFlow()
            self.opening = nil
            self.openedAt = nil
            then()
        }
    }

    /// "Vào" pressed: the minute options (nothing happens while the countdown runs).
    func openEnterChoices() {
        guard var current = flow else { return }
        if current.showMinutes(now: now) { flow = current }
    }

    func openAlternative() {
        guard var current = flow else { return }
        current.showActivities()
        flow = current
    }

    func backInWarning() {
        guard var current = flow else { return }
        current.back()
        flow = current
    }

    func selectActivity(_ name: String) {
        guard var current = flow else { return }
        current.select(activity: name)
        flow = current
    }

    func setActivityMinutes(_ minutes: Int) {
        guard var current = flow else { return }
        current.setActivityMinutes(minutes)
        flow = current
    }

    /// Minutes picked after "Vào": stores the decision, schedules the reminders and the Live Activity, lets the
    /// gate open and then opens the app.
    func enter(minutes: Int) {
        guard let current = flow, opening == nil else { return }
        let t = now
        let zone = deviceTzOffset(at: t)
        let app = current.context.app
        let result = mutate { $0.decide(eventId: current.context.eventId, choice: .enter(minutes: minutes), now: t, tz: zone) }
        guard handle(result) else { return }
        Notifier.cancel(identifiers: NotificationIds.visit(app: app))
        if let visit = state.runningVisits(now: t).first(where: { AppName.key($0.app) == AppName.key(app) }) {
            Notifier.schedule(visitNotificationSpecs(visit, milestones: state.prefs.milestones), now: t)
            if state.prefs.liveActivity { LiveVisit.start(visit) }
        }
        open(.gate, eventId: current.context.eventId, lasting: 0.7) {
            if let link = AppLinks.urlString(for: app) {
                SystemActions.open(urlString: link, orElse: AppLinks.fallbackUrlString(for: app))
            }
        }
    }

    /// "Bắt đầu" on the activity picker: stores the decision and schedules the end-of-activity notification.
    func startActivity() {
        guard let current = flow else { return }
        let t = now
        let zone = deviceTzOffset(at: t)
        let result = mutate { $0.decide(eventId: current.context.eventId, choice: current.activityChoice, now: t, tz: zone) }
        guard handle(result) else { return }
        refreshFlow()
        if case .some(.success(let outcome)) = result, let spec = activityNotificationSpec(event: outcome.event) {
            Notifier.cancel(identifiers: [spec.identifier])
            Notifier.schedule([spec], now: t)
        }
    }

    /// "Về màn hình chính" and "Xong": puts the warning screen away; `goHome` also leaves the app.
    func finishWarning(goHome: Bool) {
        if let current = flow, case .activity = current.phase {
            Notifier.cancel(identifiers: [NotificationIds.activity(eventId: current.context.eventId)])
        }
        flow = nil
        if goHome { SystemActions.goHome() }
    }

    /// True when the decision went through; otherwise shows why.
    private func handle(_ result: Result<DecisionOutcome, CoreError>?) -> Bool {
        switch result {
        case .some(.success):
            return true
        case .some(.failure(let error)):
            errorMessage = error.message
            refreshFlow()
            return false
        case .none:
            errorMessage = AppWording.errorSaving
            return false
        }
    }

    // MARK: Changes and the confirmation

    /// Tries a change without confirmation. When it weakens protection the confirmation sheet opens; the
    /// change runs again with `confirmed: true` from `confirmPendingChange`.
    func request(_ change: StateChange) {
        run(change, confirmed: false)
    }

    private func run(_ change: StateChange, confirmed: Bool) {
        let t = now
        let zone = deviceTzOffset(at: t)
        let result = mutate { $0.apply(change, confirmed: confirmed, now: t, tz: zone) }
        switch result {
        case .some(.success):
            pendingChange = nil
            confirmGate = nil
        case .some(.failure(.needsConfirm)):
            if confirmed {
                errorMessage = CoreError.needsConfirm.message
                pendingChange = nil
                confirmGate = nil
            } else {
                pendingChange = change
                confirmGate = ConfirmGate(startedAt: t)
            }
        case .some(.failure(let error)):
            pendingChange = nil
            confirmGate = nil
            errorMessage = error.message
        case .none:
            pendingChange = nil
            confirmGate = nil
            errorMessage = AppWording.errorSaving
        }
    }

    /// "Xác nhận" in the sheet (the sheet only enables it after the wait and the typed phrase).
    func confirmPendingChange(typed: String) {
        guard let change = pendingChange, let gate = confirmGate, gate.canConfirm(input: typed, now: now) else { return }
        run(change, confirmed: true)
    }

    /// "Giữ nguyên bảo vệ".
    func cancelPendingChange() {
        pendingChange = nil
        confirmGate = nil
    }

    // MARK: Study

    @discardableResult
    func startStudy(minutes: Int, label: String) -> Bool {
        let t = now
        let result = mutate { $0.startStudy(minutes: minutes, label: label, now: t, tz: deviceTzOffset(at: t)) }
        switch result {
        case .some(.failure(let error)): errorMessage = error.message
        case .none: errorMessage = AppWording.errorSaving
        default: return true
        }
        return false
    }

    // MARK: Notifications

    /// iOS asks only once; after a refusal the switch is in the system settings.
    func requestNotificationPermission() {
        if permission == .denied {
            SystemActions.open(urlString: UIApplication.openNotificationSettingsURLString)
            return
        }
        Task { self.permission = await Notifier.requestPermission() }
    }
}
