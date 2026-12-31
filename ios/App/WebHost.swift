import SwiftUI
import WebKit

struct WebHost: UIViewRepresentable {
    let webView: WKWebView
    let active: Bool

    func makeUIView(context: Context) -> UIView { HostView() }

    func updateUIView(_ view: UIView, context: Context) {
        guard active, webView.superview !== view else { return }
        if let previous = webView.superview, let copy = webView.snapshotView(afterScreenUpdates: false) {
            previous.addSubview(copy)
        }
        view.subviews.forEach { $0.removeFromSuperview() }
        webView.frame = view.bounds
        view.addSubview(webView)
    }
}

private final class HostView: UIView {
    override func layoutSubviews() {
        super.layoutSubviews()
        subviews.forEach { $0.frame = bounds }
    }
}

struct ShareSheet: UIViewControllerRepresentable {
    let url: URL

    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: [url], applicationActivities: nil)
    }

    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}
