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
        CAPPluginMethod(name: "maj", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "partages", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "partageFait", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "partageCle", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "partageSession", returnType: CAPPluginReturnPromise)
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

    // « Partager › Mijonote » : l'extension Partage range chaque lien ou texte sous le service « partage » du même
    // trousseau ; la page les lit à l'ouverture (native.js), puis efface chacun une fois ajouté au carnet.
    private func partage(_ nom: String?) -> [String: Any] {
        var q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "partage",
                                kSecAttrAccessGroup as String: groupe]
        if let nom = nom { q[kSecAttrAccount as String] = nom }
        return q
    }

    @objc func partages(_ call: CAPPluginCall) {
        if groupe.isEmpty { call.resolve(["liste": []]); return }
        var q = partage(nil)
        q[kSecReturnAttributes as String] = true
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitAll
        var r: CFTypeRef?
        var liste: [[String: String]] = []
        if SecItemCopyMatching(q as CFDictionary, &r) == errSecSuccess, let l = r as? [[String: Any]] {
            for e in l {
                guard let id = e[kSecAttrAccount as String] as? String, let d = e[kSecValueData as String] as? Data,
                      let t = String(data: d, encoding: .utf8) else { continue }
                liste.append(["id": id, "texte": t])
            }
        }
        liste.sort { ($0["id"] ?? "") < ($1["id"] ?? "") }
        call.resolve(["liste": liste])
    }

    @objc func partageFait(_ call: CAPPluginCall) {
        guard let id = call.getString("id"), !id.isEmpty, !groupe.isEmpty else { call.resolve(); return }
        SecItemDelete(partage(id) as CFDictionary)
        call.resolve()
    }

    // La clé de la boîte de partage du compte (+ la langue), pour que la fenêtre « Enregistrer » fasse lire et ranger la
    // recette par le serveur (fonction « mijonote », actions importer / suivre). Donnée seulement avec un compte connecté
    // et l'accord pour l'IA ; cle vide = effacée (déconnexion, IA coupée) : la fenêtre range alors le lien comme avant.
    @objc func partageCle(_ call: CAPPluginCall) {
        if groupe.isEmpty { call.resolve(); return }
        let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "partage-cle",
                                kSecAttrAccessGroup as String: groupe, kSecAttrAccount as String: "cle"]
        let cle = call.getString("cle") ?? ""
        if cle.isEmpty { SecItemDelete(q as CFDictionary); call.resolve(); return }
        let data = Data(cle.utf8)
        if SecItemUpdate(q as CFDictionary, [kSecValueData as String: data] as CFDictionary) != errSecSuccess {
            var a = q
            a[kSecValueData as String] = data
            a[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
            SecItemAdd(a as CFDictionary, nil)
        }
        call.resolve()
    }
    // Session à part pour la fenêtre « Partager › Mijonote » (jamais celle de l'appli, voir mijonote/index.ts action « session ») :
    // { lire: true } la rend, { valeur: "…" } la range, { valeur: "" } l'efface. L'extension la met à jour quand elle la rafraîchit.
    @objc func partageSession(_ call: CAPPluginCall) {
        if groupe.isEmpty { call.resolve(["valeur": ""]); return }
        let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "partage-session",
                                kSecAttrAccessGroup as String: groupe, kSecAttrAccount as String: "session"]
        if call.getBool("lire") ?? false {
            var l = q
            l[kSecReturnData as String] = true
            l[kSecMatchLimit as String] = kSecMatchLimitOne
            var r: CFTypeRef?
            let v = SecItemCopyMatching(l as CFDictionary, &r) == errSecSuccess ? (r as? Data).flatMap { String(data: $0, encoding: .utf8) } ?? "" : ""
            call.resolve(["valeur": v])
            return
        }
        let valeur = call.getString("valeur") ?? ""
        if valeur.isEmpty { SecItemDelete(q as CFDictionary); call.resolve(); return }
        let data = Data(valeur.utf8)
        if SecItemUpdate(q as CFDictionary, [kSecValueData as String: data] as CFDictionary) != errSecSuccess {
            var a = q
            a[kSecValueData as String] = data
            a[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            SecItemAdd(a as CFDictionary, nil)
        }
        call.resolve()
    }
}
