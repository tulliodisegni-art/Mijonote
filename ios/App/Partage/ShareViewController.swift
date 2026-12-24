import UIKit
import UniformTypeIdentifiers
import Security

// « Partager › Mijonote » (Instagram, TikTok, Safari, Notes…) : une petite fenêtre par-dessus l'appli d'où l'on
// partage. « Enregistrer » range le lien ou le texte dans le trousseau partagé avec Mijonote (groupe « AppGroupe »
// de Info.plist, keychain-access-groups dans Partage.entitlements) ; Mijonote le lit à sa prochaine ouverture
// (WidgetPont.swift › partages). On reste dans l'appli d'origine : Apple ne permet pas à une extension
// « Partager » d'ouvrir son appli (seuls les anciens widgets « Aujourd'hui » en ont le droit).
class ShareViewController: UIViewController {
    private var texte = ""
    private let carte = UIView()
    private let titre = UILabel()
    private let apercu = UILabel()
    private let bEnregistrer = UIButton(type: .system)
    private let bAnnuler = UIButton(type: .system)
    private var lu = false

    private let tomate = UIColor(red: 0.77, green: 0.29, blue: 0.18, alpha: 1)

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor.black.withAlphaComponent(0.35)

        carte.backgroundColor = .secondarySystemBackground
        carte.layer.cornerRadius = 18
        carte.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(carte)

        titre.text = "Ajouter à Mijonote"
        titre.font = .systemFont(ofSize: 18, weight: .bold)
        titre.textColor = .label
        apercu.text = "Lecture du partage…"
        apercu.font = .systemFont(ofSize: 14)
        apercu.textColor = .secondaryLabel
        apercu.numberOfLines = 3

        bEnregistrer.setTitle("Enregistrer", for: .normal)
        bEnregistrer.titleLabel?.font = .systemFont(ofSize: 17, weight: .semibold)
        bEnregistrer.backgroundColor = tomate
        bEnregistrer.setTitleColor(.white, for: .normal)
        bEnregistrer.layer.cornerRadius = 12
        bEnregistrer.isEnabled = false
        bEnregistrer.alpha = 0.5
        bEnregistrer.addTarget(self, action: #selector(enregistrer), for: .touchUpInside)

        bAnnuler.setTitle("Annuler", for: .normal)
        bAnnuler.titleLabel?.font = .systemFont(ofSize: 16)
        bAnnuler.setTitleColor(.secondaryLabel, for: .normal)
        bAnnuler.addTarget(self, action: #selector(annuler), for: .touchUpInside)

        let pile = UIStackView(arrangedSubviews: [titre, apercu, bEnregistrer, bAnnuler])
        pile.axis = .vertical
        pile.spacing = 12
        pile.setCustomSpacing(18, after: apercu)
        pile.translatesAutoresizingMaskIntoConstraints = false
        carte.addSubview(pile)

        NSLayoutConstraint.activate([
            carte.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 12),
            carte.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -12),
            carte.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -12),
            pile.topAnchor.constraint(equalTo: carte.topAnchor, constant: 20),
            pile.leadingAnchor.constraint(equalTo: carte.leadingAnchor, constant: 20),
            pile.trailingAnchor.constraint(equalTo: carte.trailingAnchor, constant: -20),
            pile.bottomAnchor.constraint(equalTo: carte.bottomAnchor, constant: -10),
            bEnregistrer.heightAnchor.constraint(equalToConstant: 50),
            bAnnuler.heightAnchor.constraint(equalToConstant: 40),
        ])
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        if lu { return }
        lu = true
        Task { @MainActor in
            self.texte = await self.lirePartage()
            if self.texte.isEmpty {
                self.apercu.text = "Rien à ajouter dans ce partage."
                self.bEnregistrer.isHidden = true
                self.bAnnuler.setTitle("Fermer", for: .normal)
            } else {
                self.apercu.text = self.texte
                self.bEnregistrer.isEnabled = true
                self.bEnregistrer.alpha = 1
            }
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
        return String(propre.joined(separator: "\n").prefix(6000))
    }

    // Rangé sous le service « partage » (le widget, lui, utilise « widget ») ; le nom commence par l'heure pour garder l'ordre.
    private func garder(_ t: String) -> Bool {
        let groupe = Bundle.main.object(forInfoDictionaryKey: "AppGroupe") as? String ?? ""
        if groupe.isEmpty { return false }
        let nom = String(format: "%013.0f", Date().timeIntervalSince1970 * 1000) + "-" + UUID().uuidString.prefix(8)
        let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "partage",
                                kSecAttrAccessGroup as String: groupe, kSecAttrAccount as String: nom,
                                kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlock,
                                kSecValueData as String: Data(t.utf8)]
        return SecItemAdd(q as CFDictionary, nil) == errSecSuccess
    }

    @objc private func enregistrer() {
        bEnregistrer.isEnabled = false
        bAnnuler.isHidden = true
        if garder(texte) {
            titre.text = "Recette gardée ✓"
            apercu.text = "Elle sera ajoutée à ton carnet à la prochaine ouverture de Mijonote."
            bEnregistrer.isHidden = true
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.6) { [weak self] in
                self?.extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
            }
        } else {
            titre.text = "Pas pu l'enregistrer"
            apercu.text = "Copie le lien, puis colle-le dans Mijonote › Ajouter › Lien."
            bEnregistrer.isHidden = true
            bAnnuler.isHidden = false
            bAnnuler.setTitle("Fermer", for: .normal)
        }
    }

    @objc private func annuler() {
        extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
    }
}
