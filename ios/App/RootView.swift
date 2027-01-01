import SwiftUI

struct RootView: View {
    let model: WebModel
    @State private var pickingMonth = false

    private static let addIcon: UIImage = {
        let blue = UIColor(named: "AccentColor")!.resolvedColor(with: UITraitCollection(userInterfaceStyle: .light))
        let plus = UIImage(systemName: "plus", withConfiguration: UIImage.SymbolConfiguration(pointSize: 21, weight: .bold))!
            .withTintColor(.white, renderingMode: .alwaysOriginal)
        let size = CGSize(width: 44, height: 44)
        return UIGraphicsImageRenderer(size: size).image { context in
            blue.setFill()
            context.cgContext.fillEllipse(in: CGRect(origin: .zero, size: size))
            plus.draw(at: CGPoint(x: (size.width - plus.size.width) / 2, y: (size.height - plus.size.height) / 2))
        }.withRenderingMode(.alwaysOriginal)
    }()

    private var selection: Binding<AppTab> {
        Binding(
            get: { model.adding ? .add : model.tab },
            set: { $0 == .add ? model.addExpense() : model.select($0) }
        )
    }

    private var confirming: Binding<Bool> {
        Binding(get: { model.confirm != nil }, set: { _ in })
    }

    private var chromeHidden: Bool { model.state.blocked || model.loadFailed }

    var body: some View {
        @Bindable var model = model
        TabView(selection: selection) {
            tab(.dashboard)
            tab(.transactions)
            Tab(value: AppTab.add) {
                host(active: model.adding)
            } label: {
                Image(uiImage: Self.addIcon)
            }
            .accessibilityLabel(AppTab.add.title)
            tab(.budget)
            tab(.analytics).badge(model.state.badge ? Text("!") : nil)
        }
        .overlay(alignment: .top) {
            if !chromeHidden {
                TopBar(model: model, pickingMonth: $pickingMonth)
                    .transition(.opacity.combined(with: .move(edge: .top)))
            }
        }
        .overlay(alignment: .bottom) { toast }
        .overlay { if !model.ready { splash } }
        .overlay { if model.loadFailed { offline } }
        .animation(.smooth(duration: 0.35), value: model.ready)
        .task { model.load() }
        .animation(.smooth(duration: 0.3), value: chromeHidden)
        .animation(.smooth(duration: 0.3), value: model.toast)
        .tint(.accentColor)
        .preferredColorScheme(model.colorScheme)
        .sheet(isPresented: $pickingMonth) {
            MonthPicker(year: model.state.year, month: model.state.month) { year, month in
                model.setMonth(year: year, month: month)
            }
        }
        .sheet(item: $model.sharedFile) { ShareSheet(url: $0.url).presentationDetents([.medium, .large]) }
        .alert(model.confirm?.title ?? "", isPresented: confirming, presenting: model.confirm) { request in
            Button(request.confirm, role: request.danger ? .destructive : nil) { answer(request, true) }
            if let cancel = request.cancel {
                Button(cancel, role: .cancel) { answer(request, false) }
            }
        } message: { Text($0.message) }
    }

    private func tab(_ tab: AppTab) -> some TabContent<AppTab> {
        Tab(tab.title, systemImage: tab.symbol, value: tab) {
            host(active: model.tab == tab && !model.adding)
        }
    }

    private func host(active: Bool) -> some View {
        WebHost(webView: model.webView, active: active)
            .ignoresSafeArea()
            .toolbarVisibility(chromeHidden ? .hidden : .visible, for: .tabBar)
    }

    private func answer(_ request: ConfirmRequest, _ value: Bool) {
        model.confirm = nil
        request.reply(value)
    }

    @ViewBuilder private var toast: some View {
        if let text = model.toast {
            Text(text)
                .font(.subheadline.weight(.semibold))
                .multilineTextAlignment(.center)
                .padding(.horizontal, 20)
                .padding(.vertical, 12)
                .glassEffect(.regular, in: .rect(cornerRadius: 24))
                .padding(.horizontal, 24)
                .padding(.bottom, 72)
                .allowsHitTesting(false)
                .transition(.opacity.combined(with: .move(edge: .bottom)))
        }
    }

    private var splash: some View {
        VStack(spacing: 20) {
            Image("Logo")
                .resizable()
                .frame(width: 112, height: 112)
                .clipShape(.rect(cornerRadius: 26, style: .continuous))
            Text("שקל שקל").font(.title.bold())
            ProgressView()
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color("LaunchBackground"), ignoresSafeAreaEdges: .all)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("splash")
    }

    private var offline: some View {
        ContentUnavailableView {
            Label("אין חיבור לאינטרנט", systemImage: "wifi.slash")
        } description: {
            Text("בפתיחה הראשונה צריך חיבור. אחר כך אפשר להשתמש באפליקציה גם בלי אינטרנט.")
        } actions: {
            Button("נסה שוב") { model.load() }.buttonStyle(.glassProminent)
        }
        .background(Color("LaunchBackground"), ignoresSafeAreaEdges: .all)
    }
}

struct TopBar: View {
    let model: WebModel
    @Binding var pickingMonth: Bool

    var body: some View {
        GlassEffectContainer(spacing: 8) {
            HStack(spacing: 8) {
                modeMenu
                Spacer(minLength: 0)
                monthControl
                Spacer(minLength: 0)
                settingsButton
            }
        }
        .padding(.horizontal, 16)
        .padding(.top, 8)
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
    }

    @ViewBuilder private var modeMenu: some View {
        if let mode = model.state.mode {
            Menu {
                Picker("חשבון", selection: Binding(get: { mode }, set: { model.setMode($0) })) {
                    Label("פרטי", systemImage: "house").tag("personal")
                    Label("עסקי", systemImage: "briefcase").tag("business")
                }
            } label: {
                Image(systemName: mode == "business" ? "briefcase" : "person")
                    .font(.body.weight(.semibold))
                    .frame(width: 44, height: 44)
                    .contentShape(.circle)
            }
            .buttonStyle(.plain)
            .glassEffect(.regular.interactive(), in: .circle)
            .accessibilityLabel("החלפת חשבון")
        } else {
            Color.clear.frame(width: 44, height: 44)
        }
    }

    private var monthTitle: String { monthNames[model.state.month] + " " + String(model.state.year) }

    private var monthControl: some View {
        HStack(spacing: 0) {
            arrow("chevron.backward", "חודש קודם", -1)
            Button { pickingMonth = true } label: {
                Text(verbatim: "\u{2067}" + monthTitle + "\u{2069}")
                    .font(.subheadline.weight(.semibold))
                    .lineLimit(1)
                    .contentTransition(.numericText())
                    .frame(minWidth: 116, minHeight: 44)
                    .contentShape(.rect)
            }
            .accessibilityLabel(Text(verbatim: monthTitle))
            .accessibilityHint("בחירת חודש")
            arrow("chevron.forward", "חודש הבא", 1)
        }
        .buttonStyle(.plain)
        .glassEffect(.regular.interactive(), in: .capsule)
        .animation(.smooth(duration: 0.25), value: model.state.month)
    }

    private func arrow(_ symbol: String, _ label: String, _ delta: Int) -> some View {
        Button { model.shiftMonth(delta) } label: {
            Image(systemName: symbol)
                .font(.footnote.weight(.bold))
                .frame(width: 44, height: 44)
                .contentShape(.rect)
        }
        .accessibilityLabel(label)
    }

    private var settingsButton: some View {
        Button {
            if model.isOnTab { model.openSettings() } else { model.select(model.tab) }
        } label: {
            Image(systemName: model.isOnTab ? "gearshape" : "xmark")
                .font(.body.weight(.semibold))
                .frame(width: 44, height: 44)
                .contentShape(.circle)
                .contentTransition(.symbolEffect(.replace))
        }
        .buttonStyle(.plain)
        .glassEffect(.regular.interactive(), in: .circle)
        .accessibilityLabel(model.isOnTab ? "הגדרות" : "סגירה")
    }
}
