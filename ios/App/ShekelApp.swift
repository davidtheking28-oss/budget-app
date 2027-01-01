import SwiftUI

@main
struct ShekelApp: App {
    @State private var model: WebModel?

    var body: some Scene {
        WindowGroup {
            ZStack {
                Color("LaunchBackground").ignoresSafeArea()
                if let model { RootView(model: model) }
            }
            .task { if model == nil { model = WebModel() } }
            .environment(\.layoutDirection, .rightToLeft)
            .environment(\.locale, Locale(identifier: "he_IL"))
        }
    }
}
