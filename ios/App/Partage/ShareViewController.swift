import UIKit
import UniformTypeIdentifiers

// « Partager › Mijonote » (Instagram, TikTok, Safari, Notes…) : récupère le lien ou le texte partagé,
// puis ouvre Mijonote avec mijonote://partage?texte=… ; l'appli le lit comme le partage du site (?texte=…).
// Sans écran : la feuille de partage se ferme et Mijonote s'ouvre tout de suite.
class ShareViewController: UIViewController {
    private var fini = false

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        if fini { return }
        fini = true
        Task { @MainActor in
            let texte = await self.lirePartage()
            self.ouvrirAppli(texte)
        }
    }

    private func lirePartage() async -> String {
        var morceaux: [String] = []
        let items = (extensionContext?.inputItems as? [NSExtensionItem]) ?? []
        for item in items {
            if let t = item.attributedContentText?.string, !t.isEmpty { morceaux.append(t) }
            for p in item.attachments ?? [] {
                if p.hasItemConformingToTypeIdentifier(UTType.url.identifier),
                   let v = try? await p.loadItem(forTypeIdentifier: UTType.url.identifier) {
                    if let u = v as? URL { morceaux.append(u.absoluteString) }
                    else if let s = v as? String { morceaux.append(s) }
                } else if p.hasItemConformingToTypeIdentifier(UTType.plainText.identifier),
                          let v = try? await p.loadItem(forTypeIdentifier: UTType.plainText.identifier) {
                    if let s = v as? String { morceaux.append(s) }
                    else if let d = v as? Data, let s = String(data: d, encoding: .utf8) { morceaux.append(s) }
                }
            }
        }
        // sans doublon (Instagram donne souvent le lien deux fois : texte + pièce jointe)
        var vus = Set<String>(), propre: [String] = []
        for m in morceaux {
            let t = m.trimmingCharacters(in: .whitespacesAndNewlines)
            if t.isEmpty || vus.contains(t) || propre.contains(where: { $0.contains(t) }) { continue }
            vus.insert(t); propre.append(t)
        }
        return propre.joined(separator: "\n")
    }

    private func ouvrirAppli(_ texte: String) {
        var c = URLComponents()
        c.scheme = "mijonote"
        c.host = "partage"
        c.queryItems = [URLQueryItem(name: "texte", value: String(texte.prefix(6000)))]
        if !texte.isEmpty, let url = c.url { ouvrir(url) }
        extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
    }

    // Une extension n'a pas UIApplication.shared : on remonte la chaîne des répondeurs jusqu'à l'application.
    private func ouvrir(_ url: URL) {
        let sel = NSSelectorFromString("openURL:options:completionHandler:")
        var r: UIResponder? = self
        while let x = r {
            if let app = x as? UIApplication, app.responds(to: sel) {
                typealias Ouvrir = @convention(c) (AnyObject, Selector, NSURL, NSDictionary, AnyObject?) -> Void
                let f = unsafeBitCast(app.method(for: sel), to: Ouvrir.self)
                f(app, sel, url as NSURL, NSDictionary(), nil)
                return
            }
            r = x.next
        }
    }
}
