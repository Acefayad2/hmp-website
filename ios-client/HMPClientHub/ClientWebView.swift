import SwiftUI
import WebKit
import UIKit

struct ClientWebView: UIViewRepresentable {
    let url: URL

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.defaultWebpagePreferences.allowsContentJavaScript = true
        configuration.websiteDataStore = .default()
        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.isInspectable = false
        webView.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData))
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {}

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        private var popup: WKWebView?
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url else { decisionHandler(.cancel); return }
            if action.navigationType == .other && url.scheme == "about" { decisionHandler(.allow); return }
            if url.scheme == "https" && url.host == "hmpeds.com" {
                // Keep the Client Hub and its same-origin documents in the app.
                if url.path == "/conversation" || url.path.hasPrefix("/api/") || url.path.hasPrefix("/.netlify/") {
                    decisionHandler(.allow)
                } else {
                    UIApplication.shared.open(url)
                    decisionHandler(.cancel)
                }
                return
            }
            if ["mailto", "tel"].contains(url.scheme ?? "") || url.scheme == "https" {
                UIApplication.shared.open(url)
            }
            decisionHandler(.cancel)
        }

        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            if let url = action.request.url, url.scheme != "about" {
                if url.scheme == "https" && (url.host == "hmpeds.com" || url.host == "seating.hmpeds.com") {
                    UIApplication.shared.open(url)
                }
                return nil
            }
            // The Client Hub uses window.open('') to prepare printable invoices,
            // agreements, and receipts. Give that window a real WebKit view.
            let script = WKUserScript(source: "window.print = function(){ window.webkit.messageHandlers.hmpPrint.postMessage('print'); };",
                                      injectionTime: .atDocumentStart, forMainFrameOnly: true)
            configuration.userContentController.addUserScript(script)
            configuration.userContentController.add(self, name: "hmpPrint")
            let child = WKWebView(frame: .zero, configuration: configuration)
            child.navigationDelegate = self
            child.uiDelegate = self
            popup = child
            let controller = UIViewController()
            controller.view.backgroundColor = .systemBackground
            child.translatesAutoresizingMaskIntoConstraints = false
            controller.view.addSubview(child)
            NSLayoutConstraint.activate([
                child.topAnchor.constraint(equalTo: controller.view.safeAreaLayoutGuide.topAnchor),
                child.leadingAnchor.constraint(equalTo: controller.view.leadingAnchor),
                child.trailingAnchor.constraint(equalTo: controller.view.trailingAnchor),
                child.bottomAnchor.constraint(equalTo: controller.view.safeAreaLayoutGuide.bottomAnchor)
            ])
            controller.navigationItem.title = "Document copy"
            controller.navigationItem.rightBarButtonItem = UIBarButtonItem(title: "Done", primaryAction: UIAction { [weak self, weak controller] _ in
                controller?.dismiss(animated: true)
                self?.popup = nil
            })
            let navigation = UINavigationController(rootViewController: controller)
            navigation.modalPresentationStyle = .pageSheet
            if let presenter = webView.window?.rootViewController?.topPresentedController {
                presenter.present(navigation, animated: true)
            }
            return child
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            showNetworkError(in: webView)
        }

        private func showNetworkError(in webView: WKWebView) {
            webView.loadHTMLString("<meta name='viewport' content='width=device-width,initial-scale=1'><body style='font:18px -apple-system;padding:24px;color:#634448;background:#fff8f1'><h1>Connection unavailable</h1><p>Check your connection, then tap Reload in the menu above.</p></body>", baseURL: nil)
        }
    }
}

extension ClientWebView.Coordinator: WKScriptMessageHandler {
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "hmpPrint", let popup else { return }
        let printController = UIPrintInteractionController.shared
        printController.printFormatter = popup.viewPrintFormatter()
        printController.present(animated: true)
    }
}

private extension UIViewController {
    var topPresentedController: UIViewController {
        presentedViewController?.topPresentedController ?? self
    }
}
