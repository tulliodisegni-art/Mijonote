import WidgetKit
import Security
import SwiftUI
import UIKit

// Widgets Mijonote sur l'écran d'accueil et l'écran verrouillé de l'iPhone.
// Les données viennent de l'appli (WidgetPont.swift côté App, préparées par native.js) : l'idée du jour avec les autres
// repas de la journée, et une réserve de recettes du carnet pour les jours suivants si l'appli n'est pas rouverte.
// Rien n'est lu sur internet : le widget ne montre que ce qui est déjà sur le téléphone.

// ---------- commun aux widgets des 3 applis ----------
// Le widget et l'appli partagent un trousseau (Keychain) : groupe « AppGroupe » de Info.plist.
// (Pas de dossier partagé App Group : la signature d'Apple dans le nuage ne sait pas le créer.)
let groupeApp = Bundle.main.object(forInfoDictionaryKey: "AppGroupe") as? String ?? ""
func lireFichier(_ nom: String) -> Data? {
    let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "widget",
                            kSecAttrAccount as String: nom, kSecAttrAccessGroup as String: groupeApp,
                            kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
    var r: CFTypeRef?
    return SecItemCopyMatching(q as CFDictionary, &r) == errSecSuccess ? r as? Data : nil
}
func lireDonnees<T: Decodable>(_ type: T.Type) -> T? {
    guard let data = lireFichier("donnees.json") else { return nil }
    return try? JSONDecoder().decode(T.self, from: data)
}
func photo(_ nom: String?) -> UIImage? {
    guard let nom = nom, !nom.isEmpty, let data = lireFichier(nom) else { return nil }
    return UIImage(data: data)
}
func cleJour(_ d: Date) -> String {
    let f = DateFormatter(); f.calendar = Calendar(identifier: .gregorian); f.locale = Locale(identifier: "fr_FR")
    f.dateFormat = "yyyy-MM-dd"; return f.string(from: d)
}
func lien(_ s: String) -> URL { URL(string: s) ?? URL(string: "about:blank")! }
extension Color {
    init(hex: UInt32, alpha: Double = 1) {
        self.init(.sRGB, red: Double((hex >> 16) & 0xff) / 255, green: Double((hex >> 8) & 0xff) / 255, blue: Double(hex & 0xff) / 255, opacity: alpha)
    }
}
extension View {
    // iOS 17 exige un fond déclaré avec containerBackground ; avant, un simple fond
    @ViewBuilder func fondWidget<V: View>(_ fond: V) -> some View {
        if #available(iOSApplicationExtension 17.0, *) { self.containerBackground(for: .widget) { fond } }
        else { self.background(fond) }
    }
}
extension WidgetConfiguration {
    func sansMarges() -> some WidgetConfiguration {
        if #available(iOSApplicationExtension 17.0, *) { return self.contentMarginsDisabled() }
        else { return self }
    }
}

// ---------- données ----------
struct Plat: Codable, Hashable {
    var id: String
    var titre: String
    var etiquette: String?
    var sous: String?
    var photo: String?
}
struct DonneesMijonote: Codable {
    var jour: String?
    var menu: [Plat]?
    var reserve: [Plat]?
}
struct EntreeMijonote: TimelineEntry {
    let date: Date
    let plats: [Plat]   // le 1er est l'idée principale
}
let exempleMijonote = [
    Plat(id: "", titre: "Ratatouille de Maman", etiquette: "Dîner", sous: "50 min, facile", photo: nil),
    Plat(id: "", titre: "Tiramisu de Tonton Marc", etiquette: "Dessert", sous: nil, photo: nil),
    Plat(id: "", titre: "Quiche aux poireaux", etiquette: "Demain midi", sous: nil, photo: nil)
]

func platsDuJour(_ d: DonneesMijonote?, _ date: Date) -> [Plat] {
    guard let d = d else { return [] }
    let menu = d.menu ?? [], reserve = d.reserve ?? []
    if d.jour == cleJour(date), !menu.isEmpty { return menu }
    // jours suivants : on tourne dans la réserve, 3 recettes par jour
    let tous = reserve.isEmpty ? menu : reserve
    guard !tous.isEmpty else { return [] }
    var decalage = 1
    if let j = d.jour {
        let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd"; f.calendar = Calendar(identifier: .gregorian)
        if let debut = f.date(from: j) {
            decalage = max(1, Calendar.current.dateComponents([.day], from: Calendar.current.startOfDay(for: debut), to: Calendar.current.startOfDay(for: date)).day ?? 1)
        }
    }
    let soir = Calendar.current.component(.hour, from: date) >= 14
    return (0..<min(3, tous.count)).map { i in
        var p = tous[(decalage * 3 + i) % tous.count]
        p.etiquette = i == 0 ? (soir ? "Ce soir ?" : "Ce midi ?") : nil
        return p
    }
}

struct ProviderMijonote: TimelineProvider {
    func placeholder(in context: Context) -> EntreeMijonote { EntreeMijonote(date: Date(), plats: exempleMijonote) }
    func getSnapshot(in context: Context, completion: @escaping (EntreeMijonote) -> Void) {
        let p = platsDuJour(lireDonnees(DonneesMijonote.self), Date())
        completion(EntreeMijonote(date: Date(), plats: p.isEmpty && context.isPreview ? exempleMijonote : p))
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<EntreeMijonote>) -> Void) {
        let d = lireDonnees(DonneesMijonote.self), cal = Calendar.current, maintenant = Date()
        var dates = [maintenant]
        let minuit = cal.startOfDay(for: maintenant)
        for jour in 0..<4 {
            for h in [6, 14] {
                if let t = cal.date(byAdding: .hour, value: jour * 24 + h, to: minuit), t > maintenant { dates.append(t) }
            }
        }
        completion(Timeline(entries: dates.map { EntreeMijonote(date: $0, plats: platsDuJour(d, $0)) }, policy: .atEnd))
    }
}

// ---------- apparence : brun chaud et terracotta de Mijonote ----------
let mjFond = Color(hex: 0x2B1E18), mjAccent = Color(hex: 0xF0A184), mjTexte = Color(hex: 0xF8EEE4), mjTerre = Color(hex: 0xB8402C)
func lienRecette(_ p: Plat) -> URL { lien(p.id.isEmpty ? "mijonote://ouvrir" : "mijonote://recette?id=" + (p.id.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "")) }

struct PhotoPlat: View {
    let plat: Plat
    var body: some View {
        if let img = photo(plat.photo) {
            Image(uiImage: img).resizable().scaledToFill()
        } else {
            ZStack {
                LinearGradient(colors: [mjTerre, Color(hex: 0x6E2A1C)], startPoint: .topLeading, endPoint: .bottomTrailing)
                Text(String(plat.titre.prefix(1)).uppercased()).font(.system(size: 46, weight: .bold, design: .serif)).foregroundColor(mjTexte.opacity(0.85))
            }
        }
    }
}

struct VueMijonote: View {
    @Environment(\.widgetFamily) var famille
    let entree: EntreeMijonote

    var body: some View {
        if entree.plats.isEmpty {
            vide
        } else if #available(iOSApplicationExtension 16.0, *), famille == .accessoryRectangular {
            verrouille
        } else if famille == .systemMedium {
            moyen
        } else {
            petit
        }
    }

    var vide: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("MIJONOTE").font(.system(size: 11, weight: .bold)).foregroundColor(mjAccent)
            Text("Ouvre Mijonote pour voir l'idée du jour").font(.system(.headline, design: .serif)).foregroundColor(mjTexte)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .padding(famille == .systemSmall || famille == .systemMedium ? 14 : 0)
        .fondWidget(mjFond)
        .widgetURL(lien("mijonote://ouvrir"))
    }

    var petit: some View {
        let p = entree.plats[0]
        return ZStack(alignment: .bottomLeading) {
            GeometryReader { g in PhotoPlat(plat: p).frame(width: g.size.width, height: g.size.height).clipped() }
            LinearGradient(colors: [mjFond.opacity(0), mjFond.opacity(0.92)], startPoint: .center, endPoint: .bottom)
            VStack(alignment: .leading, spacing: 2) {
                Text((p.etiquette ?? "Idée du jour").uppercased()).font(.system(size: 10, weight: .bold)).foregroundColor(Color(hex: 0xF6C2AD))
                Text(p.titre).font(.system(size: 17, weight: .bold, design: .serif)).foregroundColor(.white).lineLimit(3).minimumScaleFactor(0.8)
            }
            .padding(12)
        }
        .fondWidget(mjFond)
        .widgetURL(lienRecette(p))
    }

    var moyen: some View {
        let p = entree.plats[0], autres = Array(entree.plats.dropFirst().prefix(2))
        return HStack(spacing: 0) {
            GeometryReader { g in PhotoPlat(plat: p).frame(width: g.size.width, height: g.size.height).clipped() }
                .frame(maxWidth: .infinity)
                .overlay(LinearGradient(colors: [mjFond.opacity(0), mjFond], startPoint: UnitPoint(x: 0.55, y: 0.5), endPoint: .trailing))
            VStack(alignment: .leading, spacing: 3) {
                Link(destination: lienRecette(p)) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text("L'IDÉE DU JOUR").font(.system(size: 10, weight: .bold)).foregroundColor(mjAccent)
                        Text(p.titre).font(.system(size: 18, weight: .bold, design: .serif)).foregroundColor(mjTexte).lineLimit(2).minimumScaleFactor(0.8)
                        if let s = p.sous, !s.isEmpty { Text(s).font(.system(size: 11)).foregroundColor(mjTexte.opacity(0.7)).lineLimit(1) }
                    }
                }
                Spacer(minLength: 4)
                if !autres.isEmpty {
                    Rectangle().fill(mjTexte.opacity(0.15)).frame(height: 1)
                    ForEach(autres, id: \.self) { a in
                        Link(destination: lienRecette(a)) {
                            HStack(spacing: 5) {
                                Text(a.etiquette ?? "Aussi").font(.system(size: 11, weight: .semibold)).foregroundColor(mjAccent)
                                Text(a.titre).font(.system(size: 11)).foregroundColor(mjTexte).lineLimit(1)
                            }
                        }
                    }
                }
            }
            .padding(.vertical, 12).padding(.leading, 6).padding(.trailing, 12)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .fondWidget(mjFond)
    }

    var verrouille: some View {
        let p = entree.plats[0]
        return VStack(alignment: .leading, spacing: 1) {
            Text(p.etiquette ?? "Idée du jour").font(.system(size: 13, weight: .bold)).lineLimit(1)
            Text(p.titre).font(.system(size: 14)).lineLimit(2)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .fondWidget(Color.clear)
        .widgetURL(lienRecette(p))
    }
}

struct WidgetMijonote: Widget {
    var familles: [WidgetFamily] {
        if #available(iOSApplicationExtension 16.0, *) { return [.systemSmall, .systemMedium, .accessoryRectangular] }
        return [.systemSmall, .systemMedium]
    }
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "MijonoteIdee", provider: ProviderMijonote()) { e in VueMijonote(entree: e) }
            .configurationDisplayName("L'idée du jour")
            .description("Une recette de ton carnet pour aujourd'hui, avec sa photo.")
            .supportedFamilies(familles)
            .sansMarges()
    }
}

@main
struct WidgetsMijonote: WidgetBundle {
    var body: some Widget { WidgetMijonote() }
}
