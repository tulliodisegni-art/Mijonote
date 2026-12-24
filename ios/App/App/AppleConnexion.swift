import UIKit
import Capacitor
import AuthenticationServices
import CryptoKit

// « Continuer avec Apple » (iPhone) : ouvre la fenêtre d'Apple (Face ID) et renvoie à l'appli le jeton d'identité,
// que la page donne ensuite à Supabase (signInWithIdToken). Pas de mot de passe, pas de secret dans l'appli.
// La page envoie un nonce brut ; Apple reçoit sa version hachée (SHA-256), comme le demande Supabase.
@objc(AppleConnexionPlugin)
public class AppleConnexionPlugin: CAPPlugin, CAPBridgedPlugin, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    public let identifier = "AppleConnexionPlugin"
    public let jsName = "AppleConnexion"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "connecter", returnType: CAPPluginReturnPromise)
    ]
    private var appel: CAPPluginCall?

    @objc func connecter(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if let ancien = self.appel { ancien.reject("Remplacé par une nouvelle demande", "ANNULE") }
            self.appel = call
            let demande = ASAuthorizationAppleIDProvider().createRequest()
            demande.requestedScopes = [.fullName, .email]
            if let brut = call.getString("nonce"), !brut.isEmpty {
                demande.nonce = SHA256.hash(data: Data(brut.utf8)).map { String(format: "%02x", $0) }.joined()
            }
            let controleur = ASAuthorizationController(authorizationRequests: [demande])
            controleur.delegate = self
            controleur.presentationContextProvider = self
            controleur.performRequests()
        }
    }

    public func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        return self.bridge?.viewController?.view.window ?? UIWindow()
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        guard let call = appel else { return }
        appel = nil
        guard let cred = authorization.credential as? ASAuthorizationAppleIDCredential,
              let donnees = cred.identityToken, let jeton = String(data: donnees, encoding: .utf8) else {
            call.reject("Réponse d'Apple incomplète", "ERREUR")
            return
        }
        call.resolve([
            "identityToken": jeton,
            "authorizationCode": cred.authorizationCode.flatMap { String(data: $0, encoding: .utf8) } ?? "",
            "email": cred.email ?? "",
            "givenName": cred.fullName?.givenName ?? "",
            "familyName": cred.fullName?.familyName ?? ""
        ])
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        guard let call = appel else { return }
        appel = nil
        if let e = error as? ASAuthorizationError, e.code == .canceled {
            call.reject("Annulé", "ANNULE")
        } else {
            call.reject(error.localizedDescription, "ERREUR")
        }
    }
}

// « Continuer avec Google » (iPhone) : Google refuse qu'on se connecte dans la page de l'appli. On ouvre donc sa page dans la
// fenêtre de connexion d'iOS (ASWebAuthenticationSession), qui se referme toute seule quand Google renvoie vers
// <schéma>://connexion#access_token=… ; la page de l'appli lit cette adresse pour ouvrir la session (account.js, googleNatif).
@objc(ConnexionWebPlugin)
public class ConnexionWebPlugin: CAPPlugin, CAPBridgedPlugin, ASWebAuthenticationPresentationContextProviding {
    public let identifier = "ConnexionWebPlugin"
    public let jsName = "ConnexionWeb"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "ouvrir", returnType: CAPPluginReturnPromise)
    ]
    private var session: ASWebAuthenticationSession?

    @objc func ouvrir(_ call: CAPPluginCall) {
        guard let texte = call.getString("url"), let adresse = URL(string: texte), let schema = call.getString("schema"), !schema.isEmpty else {
            call.reject("Adresse manquante", "ERREUR")
            return
        }
        DispatchQueue.main.async {
            self.session?.cancel()
            let s = ASWebAuthenticationSession(url: adresse, callbackURLScheme: schema) { retour, erreur in
                self.session = nil
                if let retour = retour {
                    call.resolve(["url": retour.absoluteString])
                } else if let e = erreur as? ASWebAuthenticationSessionError, e.code == .canceledLogin {
                    call.reject("Annulé", "ANNULE")
                } else {
                    call.reject(erreur?.localizedDescription ?? "Erreur", "ERREUR")
                }
            }
            s.presentationContextProvider = self
            s.prefersEphemeralWebBrowserSession = false
            self.session = s
            if !s.start() { self.session = nil; call.reject("Impossible d'ouvrir la connexion", "ERREUR") }
        }
    }

    public func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        return self.bridge?.viewController?.view.window ?? UIWindow()
    }
}

// Écran principal de l'appli : celui de Capacitor, plus le module « Continuer avec Apple » ci-dessus et celui des widgets.
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(AppleConnexionPlugin())
        bridge?.registerPluginInstance(ConnexionWebPlugin()) // « Continuer avec Google »
        bridge?.registerPluginInstance(WidgetPlugin()) // widgets de l'écran d'accueil (WidgetPont.swift)
    }
}
