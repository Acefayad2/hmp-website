import SwiftUI
import WebKit

private enum Brand {
    static let plum = Color(red: 0.38, green: 0.27, blue: 0.28)
    static let cream = Color(red: 0.99, green: 0.96, blue: 0.93)
    static let ink = Color(red: 0.20, green: 0.14, blue: 0.15)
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
        .preferredColorScheme(.light)
    }

    private var welcome: some View {
        ScrollView {
            VStack(spacing: 20) {
                Image("HMPLogo")
                    .resizable().scaledToFit().frame(maxWidth: 230, maxHeight: 150)
                    .accessibilityLabel("HMP Luxury Event Services")
                Text("Your Event Hub")
                    .font(.system(.largeTitle, design: .serif, weight: .bold))
                    .foregroundStyle(Brand.ink)
                Text("Open the private link HMP sent you to see messages, event documents, and Guest Seating.")
                    .font(.body)
                    .multilineTextAlignment(.center)
                    .foregroundStyle(Brand.ink)
                VStack(alignment: .leading, spacing: 8) {
                    Text("Private HMP link")
                        .font(.headline)
                        .foregroundStyle(Brand.ink)
                    TextField("", text: $linkText, prompt: Text("Paste your private HMP link").foregroundColor(Brand.plum))
                        .textContentType(.URL).keyboardType(.URL).textInputAutocapitalization(.never)
                        .autocorrectionDisabled().privacySensitive()
                        .font(.body)
                        .foregroundStyle(Brand.ink)
                        .padding()
                        .background(.white, in: RoundedRectangle(cornerRadius: 14))
                        .overlay(RoundedRectangle(cornerRadius: 14).stroke(Brand.plum, lineWidth: 1.5))
                        .accessibilityIdentifier("privateLinkField")
                }
                Button("Open Client Hub") { open(linkText) }
                    .font(.headline)
                    .buttonStyle(.borderedProminent)
                    .frame(maxWidth: .infinity, minHeight: 52)
                    .accessibilityIdentifier("openClientHubButton")
                Button("Paste from Clipboard") {
                    if let value = UIPasteboard.general.string { linkText = value; open(value) }
                }
                .font(.body.weight(.semibold))
                .buttonStyle(.bordered)
                .frame(minHeight: 48)
                Text("Your six-digit PIN is still required. Keep your private link confidential.")
                    .font(.body)
                    .multilineTextAlignment(.center)
                    .foregroundStyle(Brand.ink)
                Link("Need help? Contact HMP", destination: URL(string: "mailto:info@hmpeds.com")!)
                    .font(.body.weight(.semibold))
                    .padding(.top, 8)
            }
            .padding(26)
            .frame(maxWidth: 500)
            .frame(maxWidth: .infinity)
        }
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
