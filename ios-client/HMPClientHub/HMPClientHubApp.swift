import SwiftUI

@main
struct HMPClientHubApp: App {
    @State private var link = LinkStore().load()
    private let store = LinkStore()

    var body: some Scene {
        WindowGroup {
            ClientHome(link: $link, store: store)
                .onOpenURL { url in
                    if let parsed = ClientLink(url.absoluteString), store.save(parsed) { link = parsed }
                }
        }
    }
}
