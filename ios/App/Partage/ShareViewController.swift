import UIKit
import UniformTypeIdentifiers
import Security
import WebKit

// « Partager › Mijonote » (Instagram, TikTok, Safari, Notes…) : une petite fenêtre par-dessus l'appli d'où l'on partage.
// On reste dans l'appli d'origine : Apple ne permet pas à une extension « Partager » d'ouvrir son appli.
// 24/12/2026 (demande de Tullio) : « Enregistrer » fait lire la recette par l'IA sur le serveur (fonction « mijonote »,
// action « importer »), qui la range directement dans le carnet du compte ; la fenêtre montre la lecture puis la recette.
// Le serveur continue même si on ferme la fenêtre. Il faut la clé que l'appli range dans le trousseau partagé (service
// « partage-cle », donnée seulement avec un compte connecté et l'accord pour l'IA). Sans elle, ou si le serveur ne répond
// pas, on garde le lien dans le trousseau (service « partage ») et Mijonote le lit à sa prochaine ouverture (WidgetPont.swift).
// 24/12/2026 au soir (Tullio : « qu'il affiche la page de l'application où il y a la lecture de l'IA, et qu'on puisse interagir
// dessus comme sur la vraie application ») : si l'appli a aussi rangé une session pour la fenêtre (service « partage-session »,
// une 2e session du compte, voir WidgetPont.swift), la fenêtre montre la vraie page Ajouter de Mijonote dans un WKWebView :
// les fichiers de l'appli (dossier « public ») sont copiés dans l'extension et servis sous capacitor://localhost (même origine
// que l'appli, acceptée par les fonctions du serveur). La lecture est confiée au serveur dès l'ouverture (« importer » en
// attente) : la page montre la carte de la recette (Enregistrer, Voir le détail, Ignorer) ; fenêtre fermée sans choisir, le
// serveur la range quand même. Sans session : la petite fenêtre d'avant.
class ShareViewController: UIViewController, WKScriptMessageHandler, WKURLSchemeHandler, WKNavigationDelegate {
    private var texte = ""
    private let carte = UIView()
    private let defile = UIScrollView()
    private let pile = UIStackView()
    private let photo = UIImageView()
    private let titre = UILabel()
    private let etat = UILabel()
    private let apercu = UILabel()
    private let roue = UIActivityIndicatorView(style: .medium)
    private let bEnregistrer = UIButton(type: .system)
    private let bAnnuler = UIButton(type: .system)
    private var lu = false
    private var fini = false
    private var hauteurDefile: NSLayoutConstraint!

    private let tomate = UIColor(red: 0.77, green: 0.29, blue: 0.18, alpha: 1)
    private let adresse = URL(string: "https://vvxkkqcmjrwytagbxdfg.supabase.co/functions/v1/mijonote")!
    private let cleApi = "sb_publishable_A-kJQIoJXxdXmjHF8iM40g_RP6myhMo"
    private var groupe: String { Bundle.main.object(forInfoDictionaryKey: "AppGroupe") as? String ?? "" }

    // la clé de la boîte de partage et la langue, rangées par l'appli (cleFenetre dans mijonote.html)
    private lazy var cle: (token: String, en: Bool)? = {
        if groupe.isEmpty { return nil }
        let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "partage-cle",
                                kSecAttrAccessGroup as String: groupe, kSecAttrAccount as String: "cle",
                                kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
        var r: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &r) == errSecSuccess, let d = r as? Data,
              let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
              let t = o["token"] as? String, t.range(of: "^[a-f0-9]{32}$", options: .regularExpression) != nil else { return nil }
        return (t, (o["lang"] as? String) == "en")
    }()
    private func L(_ fr: String, _ en: String) -> String { (cle?.en ?? false) ? en : fr }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor.black.withAlphaComponent(0.35)

        carte.backgroundColor = .secondarySystemBackground
        carte.layer.cornerRadius = 18
        carte.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(carte)

        photo.contentMode = .scaleAspectFill
        photo.clipsToBounds = true
        photo.layer.cornerRadius = 12
        photo.isHidden = true
        titre.text = L("Ajouter à Mijonote", "Add to Mijonote")
        titre.font = .systemFont(ofSize: 19, weight: .bold)
        titre.textColor = .label
        titre.numberOfLines = 3
        etat.font = .systemFont(ofSize: 15, weight: .semibold)
        etat.textColor = tomate
        etat.numberOfLines = 0
        etat.isHidden = true
        apercu.text = L("Lecture du partage…", "Reading the share…")
        apercu.font = .systemFont(ofSize: 15)
        apercu.textColor = .label
        apercu.numberOfLines = 0
        roue.hidesWhenStopped = true
        roue.color = tomate

        pile.axis = .vertical
        pile.spacing = 10
        pile.translatesAutoresizingMaskIntoConstraints = false
        [photo, titre, roue, etat, apercu].forEach { pile.addArrangedSubview($0) }
        pile.setCustomSpacing(14, after: photo)
        defile.translatesAutoresizingMaskIntoConstraints = false
        defile.addSubview(pile)

        bEnregistrer.setTitle(L("Enregistrer", "Save"), for: .normal)
        bEnregistrer.titleLabel?.font = .systemFont(ofSize: 17, weight: .semibold)
        bEnregistrer.backgroundColor = tomate
        bEnregistrer.setTitleColor(.white, for: .normal)
        bEnregistrer.layer.cornerRadius = 12
        bEnregistrer.isEnabled = false
        bEnregistrer.alpha = 0.5
        bEnregistrer.addTarget(self, action: #selector(enregistrer), for: .touchUpInside)

        bAnnuler.setTitle(L("Annuler", "Cancel"), for: .normal)
        bAnnuler.titleLabel?.font = .systemFont(ofSize: 16)
        bAnnuler.setTitleColor(.secondaryLabel, for: .normal)
        bAnnuler.addTarget(self, action: #selector(annuler), for: .touchUpInside)

        let bas = UIStackView(arrangedSubviews: [bEnregistrer, bAnnuler])
        bas.axis = .vertical
        bas.spacing = 6
        bas.translatesAutoresizingMaskIntoConstraints = false
        carte.addSubview(defile)
        carte.addSubview(bas)

        hauteurDefile = defile.heightAnchor.constraint(equalToConstant: 60)
        hauteurDefile.priority = .defaultHigh
        NSLayoutConstraint.activate([
            carte.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 12),
            carte.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -12),
            carte.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -12),
            carte.topAnchor.constraint(greaterThanOrEqualTo: view.safeAreaLayoutGuide.topAnchor, constant: 40),
            defile.topAnchor.constraint(equalTo: carte.topAnchor, constant: 20),
            defile.leadingAnchor.constraint(equalTo: carte.leadingAnchor, constant: 20),
            defile.trailingAnchor.constraint(equalTo: carte.trailingAnchor, constant: -20),
            hauteurDefile,
            pile.topAnchor.constraint(equalTo: defile.contentLayoutGuide.topAnchor),
            pile.bottomAnchor.constraint(equalTo: defile.contentLayoutGuide.bottomAnchor),
            pile.leadingAnchor.constraint(equalTo: defile.frameLayoutGuide.leadingAnchor),
            pile.trailingAnchor.constraint(equalTo: defile.frameLayoutGuide.trailingAnchor),
            photo.heightAnchor.constraint(equalToConstant: 150),
            bas.topAnchor.constraint(equalTo: defile.bottomAnchor, constant: 16),
            bas.leadingAnchor.constraint(equalTo: carte.leadingAnchor, constant: 20),
            bas.trailingAnchor.constraint(equalTo: carte.trailingAnchor, constant: -20),
            bas.bottomAnchor.constraint(equalTo: carte.bottomAnchor, constant: -10),
            bEnregistrer.heightAnchor.constraint(equalToConstant: 50),
            bAnnuler.heightAnchor.constraint(equalToConstant: 40),
        ])
    }

    // la carte grandit avec son contenu (photo, ingrédients), puis on fait défiler
    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        let voulu = pile.systemLayoutSizeFitting(CGSize(width: defile.bounds.width, height: 0),
                                                 withHorizontalFittingPriority: .required, verticalFittingPriority: .fittingSizeLevel).height
        if abs(hauteurDefile.constant - voulu) > 0.5 { hauteurDefile.constant = voulu }
    }
    private func relayout() {
        UIView.animate(withDuration: 0.25) { self.view.setNeedsLayout(); self.view.layoutIfNeeded() }
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        if lu { return }
        lu = true
        Task { @MainActor in
            self.texte = await self.lirePartage()
            if !self.texte.isEmpty, self.cle != nil, self.session != nil, self.dossier != nil {
                await self.ouvrirPage()
                return
            }
            if self.texte.isEmpty {
                self.apercu.text = self.L("Rien à ajouter dans ce partage.", "Nothing to add in this share.")
                self.bEnregistrer.isHidden = true
                self.bAnnuler.setTitle(self.L("Fermer", "Close"), for: .normal)
            } else {
                self.apercu.text = self.texte.count > 280 ? String(self.texte.prefix(280)) + "…" : self.texte
                self.apercu.textColor = .secondaryLabel
                self.bEnregistrer.isEnabled = true
                self.bEnregistrer.alpha = 1
            }
            self.relayout()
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

    // Copie de secours dans le trousseau, rangée sous le service « partage » (le widget, lui, utilise « widget ») ;
    // le nom commence par l'heure pour garder l'ordre, puis l'identifiant donné au serveur.
    private func garder(_ t: String, _ id: String) -> String? {
        if groupe.isEmpty { return nil }
        let nom = String(format: "%013.0f", Date().timeIntervalSince1970 * 1000) + "-" + id
        let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "partage",
                                kSecAttrAccessGroup as String: groupe, kSecAttrAccount as String: nom,
                                kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlock,
                                kSecValueData as String: Data(t.utf8)]
        return SecItemAdd(q as CFDictionary, nil) == errSecSuccess ? nom : nil
    }
    private func oublier(_ nom: String) {
        let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "partage",
                                kSecAttrAccessGroup as String: groupe, kSecAttrAccount as String: nom]
        SecItemDelete(q as CFDictionary)
    }

    private func appeler(_ corps: [String: Any], delai: TimeInterval = 20) async -> (Int, [String: Any])? {
        var r = URLRequest(url: adresse, timeoutInterval: delai)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "content-type")
        r.setValue(cleApi, forHTTPHeaderField: "apikey")
        r.httpBody = try? JSONSerialization.data(withJSONObject: corps)
        guard let (d, rep) = try? await URLSession.shared.data(for: r), let h = rep as? HTTPURLResponse else { return nil }
        return (h.statusCode, (try? JSONSerialization.jsonObject(with: d) as? [String: Any]) ?? [:])
    }

    @objc private func enregistrer() {
        bEnregistrer.isEnabled = false
        bEnregistrer.isHidden = true
        let id = UUID().uuidString.lowercased()
        let secours = garder(texte, id)
        guard let cle = cle else { gardeSeulement(secours != nil); return }
        titre.text = L("Ajout à ton carnet…", "Adding to your cookbook…")
        etat.text = L("L'IA lit la recette", "AI is reading the recipe")
        etat.isHidden = false
        roue.startAnimating()
        apercu.text = L("Tu peux fermer cette fenêtre : Mijonote continue tout seul et range la recette dans ton carnet.",
                        "You can close this window: Mijonote keeps going and saves the recipe to your cookbook.")
        bAnnuler.setTitle(L("Fermer", "Close"), for: .normal)
        relayout()
        Task { @MainActor in
            let r = await self.appeler(["action": "importer", "token": cle.token, "id": id, "texte": self.texte, "lang": cle.en ? "en" : "fr"])
            guard let r = r, r.0 == 200, (r.1["ok"] as? Bool) == true else {
                self.roue.stopAnimating()
                if secours != nil { self.gardeSeulement(true) } else {
                    self.montrerErreur((r?.1["error"] as? String) ?? self.L("Pas de connexion. Réessaie quand tu as internet.", "No connection. Try again when you're online."))
                }
                return
            }
            if let s = secours { self.oublier(s) } // le serveur l'a : la copie de secours ne sert plus
            await self.suivre(cle.token, id)
        }
    }

    // la lecture prend souvent 20 à 60 secondes : on regarde où elle en est toutes les 2 secondes, tant que la fenêtre est ouverte
    private func suivre(_ token: String, _ id: String) async {
        let debut = Date()
        while !fini && Date().timeIntervalSince(debut) < 170 {
            try? await Task.sleep(nanoseconds: 2_000_000_000)
            guard let rep = await appeler(["action": "suivre", "token": token, "id": id], delai: 10), rep.0 == 200 else { continue }
            let o = rep.1
            let e = o["etat"] as? String ?? ""
            if e == "lecture" { continue }
            let res = o["resultat"] as? [String: Any] ?? [:]
            roue.stopAnimating()
            if e == "fait" || e == "parti" { await montrerRecette(res, photoUrl: o["photo"] as? String); return }
            if let err = res["erreur"] as? String { montrerErreur(err); return }
            // l'appli s'en occupe à sa prochaine ouverture (lien d'une recette Mijonote…)
            titre.text = L("Recette gardée ✓", "Recipe kept ✓")
            etat.isHidden = true
            apercu.text = L("Elle sera ajoutée à ton carnet à la prochaine ouverture de Mijonote.", "It will be added next time you open Mijonote.")
            finir()
            return
        }
        if fini { return }
        roue.stopAnimating()
        etat.text = L("Toujours en cours", "Still working")
        apercu.text = L("La lecture est longue : la recette arrivera dans ton carnet dans un moment, tu peux fermer.",
                        "It's taking a while: the recipe will be in your cookbook soon, you can close.")
        finir()
    }

    private func montrerRecette(_ res: [String: Any], photoUrl: String?) async {
        let liste = res["recettes"] as? [[String: Any]] ?? []
        let r = liste.first ?? [:]
        titre.text = (r["titre"] as? String) ?? L("Recette", "Recipe")
        etat.isHidden = false
        if (res["deja"] as? Bool) == true {
            etat.text = L("Déjà dans ton carnet ✓", "Already in your cookbook ✓")
            apercu.text = ""
            apercu.isHidden = true
            finir()
            return
        }
        etat.text = liste.count > 1 ? L("\(liste.count) recettes enregistrées dans ton carnet ✓", "\(liste.count) recipes saved to your cookbook ✓")
                                    : L("Enregistrée dans ton carnet ✓", "Saved to your cookbook ✓")
        var lignes: [String] = []
        if let s = r["resume"] as? String, !s.isEmpty { lignes.append(s) }
        var info: [String] = []
        if let p = r["portions"] as? Int { info.append(L("\(p) portions", "\(p) servings")) }
        if let t = r["temps"] as? Int, t > 0 { info.append(t < 60 ? "\(t) min" : t % 60 == 0 ? "\(t / 60) h" : "\(t / 60) h " + String(format: "%02d", t % 60)) }
        if !info.isEmpty { lignes.append(info.joined(separator: " · ")) }
        let ings = r["ingredients"] as? [String] ?? []
        if !ings.isEmpty {
            lignes.append("")
            lignes.append(L("Ingrédients", "Ingredients"))
            lignes.append(contentsOf: ings.prefix(12).map { "•  " + $0 })
            if ings.count > 12 { lignes.append("…") }
        }
        apercu.textColor = .label
        apercu.text = lignes.joined(separator: "\n")
        finir()
        if let u = photoUrl, let url = URL(string: u), url.scheme == "https",
           let rep = try? await URLSession.shared.data(from: url), let img = UIImage(data: rep.0) {
            photo.image = img
            photo.isHidden = false
            relayout()
        }
    }

    private func montrerErreur(_ m: String) {
        titre.text = L("Pas lue pour l'instant", "Not read yet")
        etat.isHidden = true
        apercu.textColor = .label
        apercu.text = m
        finir()
    }

    // sans clé (pas connecté dans Mijonote, IA pas acceptée) ou serveur injoignable : comme avant
    private func gardeSeulement(_ ok: Bool) {
        bAnnuler.isHidden = true
        etat.isHidden = true
        if ok {
            titre.text = L("Recette gardée ✓", "Recipe kept ✓")
            apercu.text = L("Elle sera ajoutée à ton carnet à la prochaine ouverture de Mijonote.", "It will be added next time you open Mijonote.")
            relayout()
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.8) { [weak self] in
                self?.extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
            }
        } else {
            titre.text = L("Pas pu l'enregistrer", "Couldn't save it")
            apercu.text = L("Copie le lien, puis colle-le dans Mijonote › Ajouter › Lien.", "Copy the link, then paste it in Mijonote › Add › Link.")
            finir()
        }
    }

    private func finir() {
        fini = true
        bEnregistrer.isHidden = true
        bAnnuler.isHidden = false
        bAnnuler.setTitle(L("Fermer", "Close"), for: .normal)
        bAnnuler.setTitleColor(tomate, for: .normal)
        bAnnuler.titleLabel?.font = .systemFont(ofSize: 17, weight: .semibold)
        relayout()
    }

    @objc private func annuler() {
        fini = true
        extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
    }
    // ---------- la vraie page de l'appli dans la fenêtre ----------
    private var web: WKWebView?

    // les fichiers web de l'appli, copiés dans l'extension au moment de la fabrication (Resources de la cible Partage)
    private lazy var dossier: URL? = {
        guard let d = Bundle.main.url(forResource: "public", withExtension: nil),
              FileManager.default.fileExists(atPath: d.appendingPathComponent("index.html").path) else { return nil }
        return d.standardizedFileURL
    }()

    private func trousseau(_ service: String, _ compte: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
         kSecAttrAccessGroup as String: groupe, kSecAttrAccount as String: compte]
    }
    // la session de la fenêtre (JSON de Supabase), rangée par l'appli puis tenue à jour par la page
    private lazy var session: String? = {
        if groupe.isEmpty { return nil }
        var q = trousseau("partage-session", "session")
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var r: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &r) == errSecSuccess, let d = r as? Data,
              let t = String(data: d, encoding: .utf8), t.contains("refresh_token") else { return nil }
        return t
    }()
    private func rangerSession(_ v: String) {
        if groupe.isEmpty { return }
        let q = trousseau("partage-session", "session")
        if v.isEmpty { SecItemDelete(q as CFDictionary); return }
        let data = Data(v.utf8)
        if SecItemUpdate(q as CFDictionary, [kSecValueData as String: data] as CFDictionary) != errSecSuccess {
            var a = q
            a[kSecValueData as String] = data
            a[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            SecItemAdd(a as CFDictionary, nil)
        }
    }

    private func ouvrirPage() async {
        guard let cle = cle else { return }
        roue.startAnimating()
        apercu.text = L("Ouverture de Mijonote…", "Opening Mijonote…")
        bEnregistrer.isHidden = true
        relayout()
        // le serveur lit la recette tout de suite, et la range même si on ferme la fenêtre ; une copie de secours d'abord
        let id = UUID().uuidString.lowercased()
        let secours = garder(texte, id)
        var job: String? = nil
        if let r = await appeler(["action": "importer", "token": cle.token, "id": id, "texte": texte, "lang": cle.en ? "en" : "fr", "attente": true], delai: 10),
           r.0 == 200, (r.1["ok"] as? Bool) == true {
            job = id
            if let s = secours { oublier(s) }
        }
        roue.stopAnimating()

        let conf = WKWebViewConfiguration()
        conf.setURLSchemeHandler(self, forURLScheme: "capacitor")
        conf.allowsInlineMediaPlayback = true
        let ucc = WKUserContentController()
        ucc.add(Relais(self), name: "fenetre")
        let infos: [Any] = [texte, job.map { $0 as Any } ?? NSNull(), cle.token, cle.en ? "en" : "fr", session.map { $0 as Any } ?? NSNull()]
        let lit = (try? JSONSerialization.data(withJSONObject: infos)).flatMap { String(data: $0, encoding: .utf8) } ?? "[]"
        // avant tout script de la page : ce qu'elle doit lire, et la session de la fenêtre (posée seulement si la page n'en a pas
        // de plus récente pour ce compte ; effacée si l'appli s'est déconnectée)
        let morceaux: [String] = [
            "(function(){var a=", lit, ";window.MJ_FENETRE={texte:a[0]||\"\",job:a[1]||null,token:a[2]||\"\",lang:a[3]||\"fr\"};",
            "try{var k=a[4],c=localStorage.getItem(\"td.auth\"),n=k?JSON.parse(k):null,o=c?JSON.parse(c):null;",
            "if(!n){if(c)localStorage.removeItem(\"td.auth\")}",
            "else if(!o||!o.user||!n.user||o.user.id!==n.user.id||(n.expires_at||0)>(o.expires_at||0))localStorage.setItem(\"td.auth\",k);",
            "}catch(e){}})();",
        ]
        let js = morceaux.joined()
        ucc.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        conf.userContentController = ucc

        let w = WKWebView(frame: .zero, configuration: conf)
        w.navigationDelegate = self
        w.translatesAutoresizingMaskIntoConstraints = false
        w.backgroundColor = UIColor(red: 1, green: 0.973, blue: 0.937, alpha: 1)
        w.isOpaque = false
        w.layer.cornerRadius = 18
        w.layer.maskedCorners = [.layerMinXMinYCorner, .layerMaxXMinYCorner]
        w.clipsToBounds = true
        view.addSubview(w)
        NSLayoutConstraint.activate([
            w.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 8),
            w.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            w.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            w.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])
        web = w
        carte.isHidden = true
        w.load(URLRequest(url: URL(string: "capacitor://localhost/index.html")!))
    }

    // messages de la page (web/native.js) : « fermer », et la session de la fenêtre chaque fois qu'elle change
    func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let m = message.body as? [String: Any], let type = m["type"] as? String else { return }
        if type == "fermer" { annuler() }
        else if type == "session", let v = m["valeur"] as? String { rangerSession(v) }
    }

    // fichiers de l'appli servis depuis le dossier « public » de l'extension (jamais en dehors)
    func webView(_ webView: WKWebView, start t: WKURLSchemeTask) {
        guard let url = t.request.url, let base = dossier else { t.didFailWithError(URLError(.fileDoesNotExist)); return }
        var chemin = url.path
        if chemin.isEmpty || chemin == "/" { chemin = "/index.html" }
        let f = base.appendingPathComponent(String(chemin.dropFirst())).standardizedFileURL
        let data: Data? = f.path.hasPrefix(base.path + "/") ? try? Data(contentsOf: f) : nil
        let types = ["html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "mjs": "text/javascript; charset=utf-8",
                     "css": "text/css; charset=utf-8", "json": "application/json", "svg": "image/svg+xml", "png": "image/png",
                     "jpg": "image/jpeg", "jpeg": "image/jpeg", "webp": "image/webp", "woff2": "font/woff2", "woff": "font/woff",
                     "ttf": "font/ttf", "ico": "image/x-icon", "webmanifest": "application/manifest+json", "wasm": "application/wasm"]
        let type = data == nil ? "text/plain" : types[f.pathExtension.lowercased()] ?? "application/octet-stream"
        let rep = HTTPURLResponse(url: url, statusCode: data == nil ? 404 : 200, httpVersion: "HTTP/1.1",
                                  headerFields: ["Content-Type": type, "Cache-Control": "no-cache"])!
        t.didReceive(rep)
        t.didReceive(data ?? Data())
        t.didFinish()
    }
    func webView(_ webView: WKWebView, stop t: WKURLSchemeTask) {}

    // on reste sur la page de l'appli : un lien externe ne remplace pas la fenêtre
    func webView(_ webView: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let sch = a.request.url?.scheme?.lowercased() ?? ""
        decisionHandler(["capacitor", "about", "blob", "data"].contains(sch) || a.targetFrame?.isMainFrame == false ? .allow : .cancel)
    }
    // la page s'est arrêtée (mémoire) : on la recharge, le partage reste confié au serveur
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }
}

// le gestionnaire de messages retient sa cible : un relais faible évite de garder la fenêtre en mémoire
private final class Relais: NSObject, WKScriptMessageHandler {
    weak var cible: WKScriptMessageHandler?
    init(_ c: WKScriptMessageHandler) { cible = c }
    func userContentController(_ u: WKUserContentController, didReceive m: WKScriptMessage) { cible?.userContentController(u, didReceive: m) }
}
