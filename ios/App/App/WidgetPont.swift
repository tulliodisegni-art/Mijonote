import Foundation
import Capacitor
import WidgetKit

// Widgets de l'écran d'accueil : la page web prépare ce qu'ils affichent (donnees.json + petites photos)
// et l'appelle ici. On l'écrit dans le dossier partagé avec l'extension « WidgetAccueil » (App Group, clé
// « AppGroupe » de Info.plist), puis on demande à l'iPhone de redessiner les widgets.
@objc(WidgetPlugin)
public class WidgetPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WidgetPlugin"
    public let jsName = "Widget"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "maj", returnType: CAPPluginReturnPromise)
    ]

    @objc func maj(_ call: CAPPluginCall) {
        guard let groupe = Bundle.main.object(forInfoDictionaryKey: "AppGroupe") as? String,
              let racine = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: groupe) else {
            call.reject("Dossier partagé introuvable", "GROUPE")
            return
        }
        let dossier = racine.appendingPathComponent("widget", isDirectory: true)
        let fm = FileManager.default
        do {
            try fm.createDirectory(at: dossier, withIntermediateDirectories: true)
            var gardes = Set<String>(["donnees.json"])
            for img in call.getArray("images", JSObject.self) ?? [] {
                guard let nom = img["nom"] as? String, let b64 = img["b64"] as? String,
                      nom.range(of: "^[A-Za-z0-9_-]{1,40}\\.jpg$", options: .regularExpression) != nil,
                      let data = Data(base64Encoded: b64), data.count < 600_000 else { continue }
                try data.write(to: dossier.appendingPathComponent(nom), options: .atomic)
                gardes.insert(nom)
            }
            for f in (try? fm.contentsOfDirectory(atPath: dossier.path)) ?? [] where !gardes.contains(f) {
                try? fm.removeItem(at: dossier.appendingPathComponent(f))
            }
            let texte = call.getString("donnees") ?? "{}"
            try Data(texte.utf8).write(to: dossier.appendingPathComponent("donnees.json"), options: .atomic)
        } catch {
            call.reject(error.localizedDescription, "ECRITURE")
            return
        }
        if #available(iOS 14.0, *) { WidgetCenter.shared.reloadAllTimelines() }
        call.resolve()
    }
}
