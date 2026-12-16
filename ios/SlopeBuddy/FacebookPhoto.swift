import FacebookCore
import FacebookLogin
import UIKit

@MainActor
final class FacebookPhoto {
    private let login = LoginManager()

    static var isConfigured: Bool {
        guard let app = Bundle.main.object(forInfoDictionaryKey: "FacebookAppID") as? String,
              let token = Bundle.main.object(forInfoDictionaryKey: "FacebookClientToken") as? String else { return false }
        return app != "0" && !app.isEmpty && app.allSatisfy(\.isNumber) && !token.isEmpty
    }

    func authorize(from presenter: UIViewController, completion: @escaping (UIImage?, String?) -> Void) {
        guard Self.isConfigured,
              let configuration = LoginConfiguration(permissions: [.publicProfile], tracking: .limited,
                  nonce: UUID().uuidString.replacingOccurrences(of: "-", with: ""), appSwitch: .enabled) else {
            completion(nil, "Facebook photo authorization isn’t configured for this build.")
            return
        }
        Profile.current = nil
        login.logIn(viewController: presenter, configuration: configuration) { [weak self] result in
            Task { @MainActor in
                guard let self else { return }
                defer {
                    self.login.logOut()
                    Profile.current = nil
                }
                switch result {
                case .success:
                    guard let url = Profile.current?.imageURL, url.scheme == "https" else {
                        completion(nil, "Facebook didn’t provide a profile photo.")
                        return
                    }
                    do {
                        let request = URLRequest(url: url, timeoutInterval: 15)
                        let (bytes, response) = try await URLSession.shared.data(for: request)
                        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode),
                              http.url?.scheme == "https", bytes.count <= 10_000_000,
                              let image = UIImage(data: bytes) else {
                            completion(nil, "Couldn’t load your Facebook profile photo. Try again.")
                            return
                        }
                        completion(image, nil)
                    } catch {
                        completion(nil, "Couldn’t load your Facebook profile photo. Try again.")
                    }
                case .cancelled:
                    completion(nil, nil)
                case .failed:
                    completion(nil, "Facebook couldn’t authorize your profile photo. Try again.")
                }
            }
        }
    }
}
