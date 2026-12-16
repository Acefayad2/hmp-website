import SwiftUI
import WebKit

private enum Brand {
    static let plum = Color(red: 0.38, green: 0.27, blue: 0.28)
    static let cream = Color(red: 0.99, green: 0.96, blue: 0.93)
}

struct ClientHome: View {
    @Binding var link: ClientLink?
    let store: LinkStore
    @State private var linkText = ""
    @State private var showInvalidLink = false
    @State private var showForget = false
    @State private var refreshID = UUID()

    var body: some View {
        Group {
            if let link {
                NavigationStack {
                    ClientWebView(url: link.url)
                        .id(refreshID)
                        .background(Brand.cream)
                        .navigationTitle("Client Hub")
                        .navigationBarTitleDisplayMode(.inline)
                        .toolbar {
                            ToolbarItem(placement: .topBarTrailing) {
                                Menu {
                                    Button("Reload", systemImage: "arrow.clockwise") { refreshID = UUID() }
                                    ShareLink(item: link.url, label: { Label("Share private link", systemImage: "square.and.arrow.up") })
                                    Button("Forget this link", systemImage: "trash", role: .destructive) { showForget = true }
                                } label: { Image(systemName: "ellipsis.circle").accessibilityLabel("Client Hub options") }
                            }
                        }
                        .confirmationDialog("Forget this private link?", isPresented: $showForget) {
                            Button("Forget link", role: .destructive) {
                                store.forget()
                                WKWebsiteDataStore.default().removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast) {}
                                self.link = nil
                            }
                        } message: { Text("You will need a new or saved HMP link to return. This device's portal session will be cleared.") }
                }
            } else {
                welcome
            }
        }
        .tint(Brand.plum)
    }

    private var welcome: some View {
        VStack(spacing: 20) {
            Spacer()
            Image("HMPLogo")
                .resizable().scaledToFit().frame(maxWidth: 230, maxHeight: 150)
                .accessibilityLabel("HMP Luxury Event Services")
            Text("Your Event Hub")
                .font(.system(size: 34, weight: .semibold, design: .serif))
                .foregroundStyle(Brand.plum)
            Text("Open the private link HMP sent you to see messages, event documents, and Guest Seating.")
                .multilineTextAlignment(.center)
                .foregroundStyle(.secondary)
            TextField("Paste your private HMP link", text: $linkText)
                .textContentType(.URL).keyboardType(.URL).textInputAutocapitalization(.never)
                .autocorrectionDisabled().privacySensitive()
                .padding().background(.white, in: RoundedRectangle(cornerRadius: 14))
                .accessibilityIdentifier("privateLinkField")
            Button("Open Client Hub") { open(linkText) }
                .buttonStyle(.borderedProminent).controlSize(.large)
                .accessibilityIdentifier("openClientHubButton")
            Button("Paste from Clipboard") {
                if let value = UIPasteboard.general.string { linkText = value; open(value) }
            }
            .buttonStyle(.bordered)
            Text("Your six-digit PIN is still required. Keep your private link confidential.")
                .font(.footnote).multilineTextAlignment(.center).foregroundStyle(.secondary)
            Spacer()
            Link("Need help? Contact HMP", destination: URL(string: "mailto:info@hmpeds.com")!)
                .font(.footnote).padding(.bottom, 18)
        }
        .padding(26)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Brand.cream.ignoresSafeArea())
        .alert("That link is not valid", isPresented: $showInvalidLink) {
            Button("OK", role: .cancel) {}
        } message: {
            Text("Use the full private Client Hub link sent by HMP. If it expired, ask HMP for a new one.")
        }
    }

    private func open(_ raw: String) {
        guard let parsed = ClientLink(raw), store.save(parsed) else { showInvalidLink = true; return }
        linkText = ""
        link = parsed
    }
}
