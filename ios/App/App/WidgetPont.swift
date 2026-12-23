import Foundation
import Capacitor
import Security
import WidgetKit

// Widgets de l'écran d'accueil : la page web prépare ce qu'ils affichent (donnees.json + petites photos)
// et l'appelle ici. On le range dans le trousseau partagé avec l'extension « WidgetAccueil » (groupe
// « AppGroupe » de Info.plist, keychain-access-groups dans les .entitlements), puis on redessine les widgets.
// Pas d'App Group : la signature d'Apple dans le nuage (clé API) ne sait pas créer ce dossier partagé.
@objc(WidgetPlugin)
public class WidgetPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WidgetPlugin"
    public let jsName = "Widget"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "maj", returnType: CAPPluginReturnPromise)
    ]

    private var groupe: String { Bundle.main.object(forInfoDictionaryKey: "AppGroupe") as? String ?? "" }

    private func base(_ nom: String?) -> [String: Any] {
        var q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "widget",
                                kSecAttrAccessGroup as String: groupe]
        if let nom = nom { q[kSecAttrAccount as String] = nom }
        return q
    }

    private func ecrire(_ nom: String, _ data: Data) -> Bool {
        let maj = SecItemUpdate(base(nom) as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        if maj == errSecSuccess { return true }
        var q = base(nom)
        q[kSecValueData as String] = data
        q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
        return SecItemAdd(q as CFDictionary, nil) == errSecSuccess
    }

    private func noms() -> [String] {
        var q = base(nil)
        q[kSecReturnAttributes as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitAll
        var r: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &r) == errSecSuccess, let l = r as? [[String: Any]] else { return [] }
        return l.compactMap { $0[kSecAttrAccount as String] as? String }
    }

    @objc func maj(_ call: CAPPluginCall) {
        if groupe.isEmpty { call.reject("Trousseau partagé introuvable", "GROUPE"); return }
        var gardes = Set<String>(["donnees.json"])
        for img in call.getArray("images", JSObject.self) ?? [] {
            guard let nom = img["nom"] as? String, let b64 = img["b64"] as? String,
                  nom.range(of: "^[A-Za-z0-9_-]{1,40}\\.jpg$", options: .regularExpression) != nil,
                  let data = Data(base64Encoded: b64), data.count < 600_000 else { continue }
            if ecrire(nom, data) { gardes.insert(nom) }
        }
        for n in noms() where !gardes.contains(n) { SecItemDelete(base(n) as CFDictionary) }
        let texte = call.getString("donnees") ?? "{}"
        if !ecrire("donnees.json", Data(texte.utf8)) { call.reject("Écriture impossible", "ECRITURE"); return }
        if #available(iOS 14.0, *) { WidgetCenter.shared.reloadAllTimelines() }
        call.resolve()
    }
}
