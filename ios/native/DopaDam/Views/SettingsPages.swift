import SwiftUI
import DopaDamCore

/// "Mức cản trở": how hard the wall is.
struct FrictionView: View {
    @Environment(AppModel.self) private var model
    @State private var form = SettingsForm(settings: DopaDamCore.Settings())
    @State private var loaded = false
    @State private var formProblem: String?

    var body: some View {
        SubPage("Mức cản trở") {
            Muted("Siết chặt thì có hiệu lực ngay. Nới lỏng thì phải chờ 60 giây và gõ câu xác nhận.")
            Card("Ngân sách mỗi ngày") {
                StepperRow(label: "Phút giải trí", value: Int(form.budget) ?? 0, range: 0...1440, step: 15, id: "settings.budget") {
                    form.budget = String($0)
                }
                Muted("0 là tắt hạn mức. Dùng hết thì không vào được nữa, tới 4 giờ sáng.")
            }
            Card("Nút Vào khóa bao lâu (giây)") {
                Muted("Hỏi càng nhiều trong một giờ thì mức càng cao.")
                ForEach(0..<4, id: \.self) { level in
                    StepperRow(label: SettingsForm.lockLabels[level], value: lock(level), range: 0...300, step: 5,
                               id: "settings.lock.\(level)") { value in
                        if level < form.lockSeconds.count { form.lockSeconds[level] = String(value) }
                    }
                }
            }
            Card("Số phút được vào") {
                BodyText("Mức 0 đến 2")
                TextField("5, 15, 30", text: Binding(get: { form.allowNormal }, set: { form.allowNormal = $0 }))
                    .modifier(DamField())
                BodyText("Mức 3")
                TextField("5, 10", text: Binding(get: { form.allowRestricted }, set: { form.allowRestricted = $0 }))
                    .modifier(DamField())
                Muted("Mỗi mức có 1 đến 4 lựa chọn, cách nhau bằng dấu phẩy.")
            }
            if let problem = formProblem {
                Muted(problem)
            }
            Button("Lưu cài đặt") {
                save()
            }
            .buttonStyle(PrimaryButtonStyle())
            .accessibilityIdentifier("settings.save")
            Button("Hoàn tác thay đổi chưa lưu") {
                withAnimation(.damSmooth) {
                    form = SettingsForm(settings: model.state.settings)
                    formProblem = nil
                }
            }
            .buttonStyle(SecondaryButtonStyle())
            .accessibilityIdentifier("settings.undo")
        }
        .onAppear {
            if !loaded {
                form = SettingsForm(settings: model.state.settings)
                loaded = true
            }
        }
    }

    private func lock(_ level: Int) -> Int {
        level < form.lockSeconds.count ? Int(form.lockSeconds[level]) ?? 0 : 0
    }

    private func save() {
        SystemActions.dismissKeyboard()
        switch form.settings() {
        case .success(let settings):
            formProblem = nil
            model.request(.settings(settings))
        case .failure(let error):
            formProblem = error.message
        }
    }
}

struct EffectsView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        SubPage("Đếm giờ và hiệu ứng") {
            Card("Khi đập đang mở") {
                toggle("Đồng hồ trên màn hình khóa", "Đếm ngược ở màn hình khóa và Dynamic Island.", \.liveActivity, "effects.live")
                Divider().overlay(Theme.border)
                toggle("Báo mốc 10, 5 và 1 phút", "Thông báo nhắc trước khi đập vỡ.", \.milestones, "effects.milestones")
            }
            Card("Cảm giác") {
                toggle("Chuyển động", "Nước chảy, tường rơi, vỡ đập. Tắt để tiết kiệm pin.", \.motion, "effects.motion")
                Divider().overlay(Theme.border)
                toggle("Rung", "Rung nhẹ khi đá chạm đất.", \.haptics, "effects.haptics")
            }
            Muted("Thông báo \"Vỡ đập!\" lúc hết giờ luôn được hẹn. Khi iPhone bật Giảm chuyển động, mọi cảnh đứng yên.")
        }
    }

    private func toggle(_ title: String, _ detail: String, _ key: WritableKeyPath<DamPrefs, Bool>, _ id: String) -> some View {
        Toggle(isOn: Binding(
            get: { model.state.prefs[keyPath: key] },
            set: { on in
                var prefs = model.state.prefs
                prefs[keyPath: key] = on
                model.setPrefs(prefs)
            })
        ) {
            VStack(alignment: .leading, spacing: 2) {
                BodyText(title)
                Muted(detail)
            }
        }
        .tint(Theme.accent)
        .accessibilityIdentifier(id)
    }
}

/// "Bảo vệ và dữ liệu".
struct DataView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        SubPage("Bảo vệ và dữ liệu") {
            Card("Bảo vệ") {
                Muted("Trên iPhone, lệnh tự động trong Phím tắt quyết định app nào bị hỏi. Muốn dừng canh một app thì xóa lệnh đó trong Phím tắt.")
                Muted("Thay đổi làm yếu đập phải chờ 60 giây và gõ câu xác nhận; đang học thì bị khóa hẳn.")
            }
            Card("Nhật ký") {
                Muted("Lưu tên app, thời điểm và lựa chọn của bạn, trong 30 ngày, chỉ trên máy này. Không lưu nội dung màn hình.")
                Muted("Xóa nhật ký sẽ đưa số lần hỏi và số phút đã dùng hôm nay về 0.")
                Button("Xóa nhật ký") {
                    model.request(.clearLog)
                }
                .buttonStyle(SecondaryButtonStyle())
                .accessibilityIdentifier("data.clear")
            }
        }
    }
}

struct AboutView: View {
    @Environment(AppModel.self) private var model

    static var version: String {
        Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
    }

    var body: some View {
        SubPage("Giới thiệu") {
            VStack(spacing: 4) {
                Beaver(mood: .stern, motion: model.motionAllowed)
                    .frame(width: 150)
                Text("DopaDam")
                    .font(Theme.font(Theme.FontSize.title, .bold))
                    .foregroundColor(Theme.text)
                Muted("Phiên bản \(Self.version)")
            }
            .frame(maxWidth: .infinity)
            Card("Dopamine và Dam") {
                BodyText("Con đập không cấm sông chảy. Nó giữ nước lại, rồi xả đúng lúc, và lấy điện từ đó.")
                BodyText("DopaDam cũng vậy: không cấm bạn vào, chỉ dựng một bức tường đủ lâu để bạn kịp nghĩ.")
            }
            Card("Người gác đập") {
                BodyText("Hải Ly, kỹ sư thủy lợi. Nghiêm khắc vì thương bạn, và vì đập này do nó xây.")
            }
            Muted("Phông chữ Be Vietnam Pro, giấy phép SIL OFL 1.1.")
        }
    }
}
