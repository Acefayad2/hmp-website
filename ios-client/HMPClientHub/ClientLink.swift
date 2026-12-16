import Foundation

struct ClientLink: Equatable {
    let url: URL

    init?(_ input: String) {
        guard let components = URLComponents(string: input.trimmingCharacters(in: .whitespacesAndNewlines)),
              components.scheme?.lowercased() == "https",
              components.host?.lowercased() == "hmpeds.com",
              components.port == nil,
              components.path == "/conversation",
              components.query == nil,
              let fragment = components.fragment,
              let items = URLComponents(string: "?" + fragment)?.queryItems,
              let token = items.first(where: { $0.name == "token" })?.value,
              token.range(of: "^[A-Za-z0-9_-]{43}$", options: .regularExpression) != nil,
              let url = components.url else { return nil }
        self.url = url
    }
}
