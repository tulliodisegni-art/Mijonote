#!/usr/bin/env python3
"""App Store Connect depuis GitHub, sans Mac ni navigateur : TestFlight et fiche de l'App Store.

  python3 app_store.py Vérifier          lecture seule : appli, builds, groupes de test, fiche, captures
  python3 app_store.py TestFlight        dernier build -> groupe externe (lien public) + relecture bêta d'Apple
  python3 app_store.py "Fiche App Store" textes, catégories, âge et captures de stores/app-store/ (rien n'est envoyé à la relecture)
  python3 app_store.py Abonnements       abonnements Mijonote+ en brouillon : groupe, produits, prix, pays, capture de relecture (rien n'est mis en vente)

Réglages de l'appli : stores/app-store/fiche.json. Captures : stores/app-store/captures/<type d'écran Apple>/*.png.
Compte de démonstration : fiche « relecture.compteDemo » = false (l'appli s'ouvre sans compte) ou l'e-mail du compte
de revue ; seul l'e-mail est écrit, le mot de passe se tape dans App Store Connect.
Clé d'API : ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8 (le contenu du .p8 n'est jamais affiché).
Le mot de passe du compte de revue n'est jamais lu, affiché ni écrit ici : Tullio le tape lui-même dans App Store Connect.
"""
import hashlib
import json
import os
import sys
import time
from pathlib import Path

import jwt
import requests

API = "https://api.appstoreconnect.apple.com/v1"
ICI = Path(__file__).resolve().parent
# le script peut vivre dans stores/app-store/ (à côté de fiche.json) ou dans scripts/
DOSSIER = ICI if (ICI / "fiche.json").exists() else ICI.parent / "stores" / "app-store"
ROOT = DOSSIER.parent.parent
CACHE = {"demoAccountPassword"}  # jamais affiché


def jeton():
    now = int(time.time())
    return jwt.encode(
        {"iss": os.environ["ASC_ISSUER_ID"], "iat": now, "exp": now + 1100, "aud": "appstoreconnect-v1"},
        os.environ["ASC_KEY_P8"].replace("\\n", "\n"),
        algorithm="ES256",
        headers={"kid": os.environ["ASC_KEY_ID"], "typ": "JWT"},
    )


def erreurs(r):
    try:
        return "; ".join(f"{e.get('title')} : {e.get('detail')}" for e in r.json().get("errors", []))[:1500]
    except Exception:
        return r.text[:500]


class ASC:
    def __init__(self):
        self.t, self.t0, self.s = None, 0.0, requests.Session()

    def entetes(self):
        if not self.t or time.time() - self.t0 > 900:
            self.t, self.t0 = jeton(), time.time()
        return {"Authorization": f"Bearer {self.t}", "Content-Type": "application/json"}

    def req(self, methode, chemin, corps=None, params=None, ok=(200, 201, 204), fatal=True):
        url = chemin if chemin.startswith("http") else API + chemin
        for essai in range(4):
            r = self.s.request(methode, url, headers=self.entetes(), json=corps, params=params, timeout=90)
            if r.status_code in (429, 500, 502, 503, 504) and essai < 3:
                time.sleep(3 * (essai + 1))
                continue
            break
        if r.status_code not in ok:
            msg = f"Erreur {r.status_code} sur {methode} {chemin.replace(API, '')} : {erreurs(r)}"
            if fatal:
                raise SystemExit(msg)
            print("  ! " + msg)
            return None
        return r.json() if r.content else {}

    def get(self, chemin, **params):
        return self.req("GET", chemin, params=params or None)

    def tout(self, chemin, **params):
        out, url, p = [], chemin, dict(params)
        p.setdefault("limit", 200)
        while url:
            d = self.req("GET", url, params=p)
            p = None
            out += d.get("data", [])
            url = (d.get("links") or {}).get("next")
        return out

    def patch(self, typ, ident, attrs=None, rels=None, fatal=True):
        data = {"type": typ, "id": ident}
        if attrs:
            data["attributes"] = attrs
        if rels:
            data["relationships"] = rels
        return self.req("PATCH", f"/{typ}/{ident}", {"data": data}, fatal=fatal)

    def post(self, typ, attrs=None, rels=None, fatal=True):
        data = {"type": typ}
        if attrs:
            data["attributes"] = attrs
        if rels:
            data["relationships"] = rels
        d = self.req("POST", f"/{typ}", {"data": data}, fatal=fatal)
        return d["data"] if d else None


def lien(typ, ident):
    return {"data": {"type": typ, "id": ident}}


def propre(attrs, court=False):
    out = {}
    for k, v in (attrs or {}).items():
        if k in CACHE or v in (None, "", [], {}):
            continue
        if court and isinstance(v, str) and len(v) > 70:
            v = f"{v[:60]}… ({len(v)} signes)"
        out[k] = v
    return out


def fiche():
    f = DOSSIER / "fiche.json"
    if not f.exists():
        raise SystemExit(f"Fichier manquant : {f.relative_to(ROOT)}")
    return json.loads(f.read_text(encoding="utf-8"))


def appli(asc, bundle):
    d = asc.get("/apps", **{"filter[bundleId]": bundle})["data"]
    if not d:
        raise SystemExit(f"Appli {bundle} introuvable dans App Store Connect (la fiche doit être créée à la main).")
    return d[0]


def version_en_cours(asc, aid, numero):
    vs = asc.tout(f"/apps/{aid}/appStoreVersions", **{"filter[platform]": "IOS"})
    v = next((x for x in vs if x["attributes"].get("versionString") == numero), None)
    return v, vs


def infos_modifiables(asc, aid):
    infos = asc.tout(f"/apps/{aid}/appInfos")
    fini = {"READY_FOR_DISTRIBUTION", "READY_FOR_SALE", "REPLACED_WITH_NEW_INFO", "REMOVED_FROM_SALE"}
    for i in infos:
        etat = i["attributes"].get("state") or i["attributes"].get("appStoreState")
        if etat not in fini:
            return i, infos
    return (infos[0] if infos else None), infos


def builds(asc, aid, version=None, n=8):
    params = {"filter[app]": aid, "sort": "-uploadedDate", "limit": n, "include": "buildBetaDetail,preReleaseVersion"}
    if version:
        params["filter[preReleaseVersion.version]"] = version
    d = asc.get("/builds", **params)
    inc = {(x["type"], x["id"]): x["attributes"] for x in d.get("included", [])}
    out = []
    for b in d["data"]:
        r = b.get("relationships", {})
        det = (r.get("buildBetaDetail") or {}).get("data") or {}
        pre = (r.get("preReleaseVersion") or {}).get("data") or {}
        out.append({
            "id": b["id"], **b["attributes"],
            "beta": inc.get(("buildBetaDetails", det.get("id")), {}),
            "versionAppli": inc.get(("preReleaseVersions", pre.get("id")), {}).get("version"),
        })
    return out


# ---------------------------------------------------------------- Vérifier (lecture seule)
def verifier(asc, f):
    app = appli(asc, f["bundleId"])
    aid, a = app["id"], app["attributes"]
    print(f"== {a.get('name')} ({f['bundleId']}, id {aid}), langue {a.get('primaryLocale')}")
    print("   droits sur le contenu :", a.get("contentRightsDeclaration"))
    v, vs = version_en_cours(asc, aid, f.get("version", "1.0"))
    for x in vs:
        xa = x["attributes"]
        print(f"   version {xa.get('versionString')} : {xa.get('appVersionState') or xa.get('appStoreState')}, "
              f"copyright {xa.get('copyright')!r}, publication {xa.get('releaseType')}")
    info, infos = infos_modifiables(asc, aid)
    for i in infos:
        ia = i["attributes"]
        print(f"   fiche {i['id']} : {ia.get('state') or ia.get('appStoreState')}, âge {ia.get('appStoreAgeRating')}")
        for c in ("primaryCategory", "secondaryCategory"):
            d = asc.req("GET", f"/appInfos/{i['id']}/relationships/{c}", ok=(200, 404), fatal=False) or {}
            print(f"     {c} : {((d.get('data') or {}).get('id'))}")
        for loc in asc.tout(f"/appInfos/{i['id']}/appInfoLocalizations"):
            print("     ", propre(loc["attributes"], court=True))
        ar = asc.req("GET", f"/appInfos/{i['id']}/ageRatingDeclaration", ok=(200, 404), fatal=False)
        if ar and ar.get("data"):
            print("     questionnaire d'âge :", json.dumps(ar["data"]["attributes"], ensure_ascii=False))
    if v:
        for loc in asc.tout(f"/appStoreVersions/{v['id']}/appStoreVersionLocalizations"):
            la = loc["attributes"]
            print(f"   textes {la.get('locale')} :", json.dumps(propre(la, court=True), ensure_ascii=False))
            for s in asc.tout(f"/appStoreVersionLocalizations/{loc['id']}/appScreenshotSets"):
                cs = asc.tout(f"/appScreenshotSets/{s['id']}/appScreenshots")
                etats = [((c["attributes"].get("assetDeliveryState") or {}).get("state")) for c in cs]
                print(f"     captures {s['attributes'].get('screenshotDisplayType')} : {len(cs)} {etats}")
        rd = asc.req("GET", f"/appStoreVersions/{v['id']}/appStoreReviewDetail", ok=(200, 404), fatal=False) or {}
        print("   infos pour la relecture (App Store) :", propre((rd.get("data") or {}).get("attributes"), court=True))
        b = asc.req("GET", f"/appStoreVersions/{v['id']}/relationships/build", ok=(200, 404), fatal=False) or {}
        print("   build choisi pour la version :", (b.get("data") or {}).get("id"))
    ps = asc.req("GET", f"/apps/{aid}/appPriceSchedule", ok=(200, 404), fatal=False) or {}
    print("   prix :", "réglé" if (ps.get("data") or {}).get("id") else "pas encore réglé")
    av = asc.req("GET", f"/apps/{aid}/appAvailabilityV2", ok=(200, 404), fatal=False) or {}
    print("   pays :", "réglés" if (av.get("data") or {}).get("id") else "pas encore réglés")
    print("   builds :")
    for b in builds(asc, aid):
        print(f"     {b.get('versionAppli')} ({b.get('version')}) {b.get('processingState')}, "
              f"externe {b['beta'].get('externalBuildState')}, interne {b['beta'].get('internalBuildState')}, "
              f"chiffrement {b.get('usesNonExemptEncryption')}, envoyé {b.get('uploadedDate')}, id {b['id']}")
    for g in asc.tout(f"/apps/{aid}/betaGroups"):
        ga = g["attributes"]
        nb = asc.get(f"/betaGroups/{g['id']}/builds", limit=50)["data"]
        print(f"   groupe « {ga.get('name')} » {'interne' if ga.get('isInternalGroup') else 'externe'} : "
              f"lien {ga.get('publicLink') if ga.get('publicLinkEnabled') else 'aucun'} (limite {ga.get('publicLinkLimit')}), "
              f"builds {[x['attributes'].get('version') for x in nb]}")
    brd = asc.req("GET", f"/apps/{aid}/betaAppReviewDetail", ok=(200, 404), fatal=False) or {}
    bra = (brd.get("data") or {}).get("attributes") or {}
    print("   relecture bêta :", propre(bra, court=True), "| mot de passe saisi :", "oui" if bra.get("demoAccountPassword") else "non")
    subs = asc.req("GET", "/betaAppReviewSubmissions", params={"filter[build]": ",".join(b["id"] for b in builds(asc, aid, n=5))},
                   ok=(200, 400, 404), fatal=False) or {}
    for s in subs.get("data", []):
        print("   envoi à la relecture bêta :", s["id"], s["attributes"].get("betaReviewState"), s["attributes"].get("submittedDate"))
    gr = asc.req("GET", f"/apps/{aid}/subscriptionGroups", params={"limit": 200}, fatal=False)
    if gr is None:
        return
    print("   abonnements :" if gr.get("data") else "   abonnements : aucun")
    for g in gr.get("data", []):
        print(f"     groupe « {g['attributes'].get('referenceName')} »")
        gl = asc.req("GET", f"/subscriptionGroups/{g['id']}/subscriptionGroupLocalizations", fatal=False) or {}
        print("       noms du groupe :", [(x["attributes"].get("locale"), x["attributes"].get("name"), x["attributes"].get("state")) for x in gl.get("data", [])])
        ab = asc.req("GET", f"/subscriptionGroups/{g['id']}/subscriptions", params={"limit": 200}, fatal=False) or {}
        for x in ab.get("data", []):
            xa = x["attributes"]
            print(f"       {xa.get('productId')} : {xa.get('state')}, {xa.get('subscriptionPeriod')}, niveau {xa.get('groupLevel')}")
            detail_abonnement(asc, x["id"])


def detail_abonnement(asc, sid):
    """Ce qu'Apple a pour un abonnement, pour trouver ce qui manque quand il reste en MISSING_METADATA (lecture seule)."""
    a = (asc.req("GET", f"/subscriptions/{sid}", fatal=False) or {}).get("data", {}).get("attributes") or {}
    print("         fiche :", {k: (len(v) if k == "reviewNote" and v else v) for k, v in a.items()})
    sl = asc.req("GET", f"/subscriptions/{sid}/subscriptionLocalizations", fatal=False) or {}
    print("         textes :", [(x["attributes"].get("locale"), x["attributes"].get("name"), x["attributes"].get("description"), x["attributes"].get("state")) for x in sl.get("data", [])])
    c = (asc.req("GET", f"/subscriptions/{sid}/appStoreReviewScreenshot", ok=(200, 404), fatal=False) or {}).get("data") or {}
    ca = c.get("attributes") or {}
    im = ca.get("imageAsset") or {}
    print("         capture :", ca.get("fileName"), im.get("width"), im.get("height"), ca.get("assetDeliveryState"))
    av = (asc.req("GET", f"/subscriptions/{sid}/subscriptionAvailability", ok=(200, 404), fatal=False) or {}).get("data") or {}
    try:
        pays = [t["id"] for t in asc.tout(f"/subscriptionAvailabilities/{av['id']}/availableTerritories")] if av.get("id") else []
        prix = [(((x.get("relationships") or {}).get("territory") or {}).get("data") or {}).get("id")
                for x in asc.tout(f"/subscriptions/{sid}/prices", include="territory")]
    except SystemExit as e:  # un détail illisible ne doit pas arrêter toute la vérification
        print(f"         pays et prix : illisibles ({str(e)[:200]})")
        return
    print(f"         pays : {len(pays)}, prix : {len(prix)}, pays sans prix : {sorted(set(pays) - set(prix))}, prix sans pays : {sorted(set(prix) - set(pays))}")


# ---------------------------------------------------------------- TestFlight
def testflight(asc, f):
    t = f["testflight"]
    app = appli(asc, f["bundleId"])
    aid = app["id"]
    print(f"== TestFlight : {app['attributes'].get('name')}")
    # 1. le dernier build de la version, une fois traité par Apple (jusqu'à 25 minutes d'attente)
    fin = time.time() + 25 * 60
    while True:
        bs = builds(asc, aid, version=f.get("version", "1.0"), n=1)
        if not bs:
            raise SystemExit("Aucun build de cette version : lance d'abord « Envoi aux stores ».")
        b = bs[0]
        etat = b.get("processingState")
        if etat == "VALID":
            break
        if etat in ("FAILED", "INVALID"):
            raise SystemExit(f"Le build {b.get('version')} a été refusé par Apple au traitement ({etat}).")
        if time.time() > fin:
            raise SystemExit(f"Le build {b.get('version')} est encore en traitement chez Apple : relance dans un moment.")
        print(f"   build {b.get('version')} en traitement chez Apple ({etat}), j'attends…")
        time.sleep(30)
    bid = b["id"]
    print(f"   build {b.get('versionAppli')} ({b.get('version')}), envoyé {b.get('uploadedDate')}")
    if b.get("usesNonExemptEncryption") is None:
        asc.patch("builds", bid, {"usesNonExemptEncryption": False})
        print("   chiffrement : standard (HTTPS) déclaré")
    # 2. « À tester » en français
    loc = f.get("langue", "fr-FR")
    locs = asc.tout(f"/builds/{bid}/betaBuildLocalizations")
    l = next((x for x in locs if x["attributes"].get("locale") == loc), None)
    if l:
        asc.patch("betaBuildLocalizations", l["id"], {"whatsNew": t["aTester"]})
    else:
        asc.post("betaBuildLocalizations", {"locale": loc, "whatsNew": t["aTester"]}, {"build": lien("builds", bid)})
    print("   « À tester » rempli")
    # 3. le groupe externe, avec son lien public
    gs = asc.tout(f"/apps/{aid}/betaGroups")
    g = next((x for x in gs if x["attributes"].get("name") == t["groupe"] and not x["attributes"].get("isInternalGroup")), None)
    reglages = {"publicLinkEnabled": True, "publicLinkLimitEnabled": True, "publicLinkLimit": t.get("limite", 100)}
    if not g:
        g = asc.post("betaGroups", {"name": t["groupe"], "feedbackEnabled": True, **reglages}, {"app": lien("apps", aid)})
        print(f"   groupe « {t['groupe']} » créé")
    elif not g["attributes"].get("publicLinkEnabled"):
        g = asc.patch("betaGroups", g["id"], reglages)["data"]
    # 4. le build dans le groupe
    dans = [x["id"] for x in asc.get(f"/betaGroups/{g['id']}/builds", limit=100)["data"]]
    if bid not in dans:
        asc.req("POST", f"/betaGroups/{g['id']}/relationships/builds", {"data": [{"type": "builds", "id": bid}]})
        print(f"   build ajouté au groupe « {t['groupe']} »")
    else:
        print(f"   build déjà dans le groupe « {t['groupe']} »")
    g = asc.get(f"/betaGroups/{g['id']}")["data"]
    print(f"   lien public : {g['attributes'].get('publicLink')} (limite {g['attributes'].get('publicLinkLimit')})")
    # 5. la relecture bêta d'Apple
    etat = asc.get(f"/builds/{bid}/buildBetaDetail")["data"]["attributes"].get("externalBuildState")
    print(f"   état pour les testeurs externes : {etat}")
    if etat not in ("READY_FOR_BETA_SUBMISSION", "MISSING_EXPORT_COMPLIANCE"):
        print("   rien à envoyer à la relecture (déjà envoyé, en cours ou accepté).")
        return
    if t.get("connexion"):
        brd = asc.req("GET", f"/apps/{aid}/betaAppReviewDetail", ok=(200, 404), fatal=False) or {}
        bra = (brd.get("data") or {}).get("attributes") or {}
        demo = (f.get("relecture") or {}).get("compteDemo")
        if (brd.get("data") or {}).get("id") and isinstance(demo, str) and not bra.get("demoAccountPassword"):
            compte_demo(asc, "betaAppReviewDetails", brd["data"]["id"], bra, demo, "TestFlight")
        if not (bra.get("demoAccountRequired") and bra.get("demoAccountName") and bra.get("demoAccountPassword")):
            print("   ⏸ Relecture pas demandée : l'appli demande un compte, et le mot de passe du compte de revue n'est pas encore "
                  "saisi dans TestFlight › Informations sur les tests (« Connexion requise »). Relance après.")
            return
    s = asc.post("betaAppReviewSubmissions", rels={"build": lien("builds", bid)}, fatal=False)
    print("   ✅ envoyé à la relecture bêta d'Apple" if s else "   ⚠ envoi à la relecture refusé (voir le message ci-dessus)")


def compte_demo(asc, typ, ident, actuel, demo, ou):
    """Le compte de démonstration pour la relecture d'Apple : jamais le mot de passe, seulement « oui/non » et l'e-mail."""
    if demo is False:
        if actuel.get("demoAccountRequired") is not False:
            asc.patch(typ, ident, {"demoAccountRequired": False})
        print(f"   compte de démonstration ({ou}) : pas nécessaire, l'appli s'ouvre sans compte")
    elif isinstance(demo, str) and demo:
        if actuel.get("demoAccountRequired") and actuel.get("demoAccountName") == demo:
            print(f"   compte de démonstration ({ou}) : {demo}, mot de passe saisi : {'oui' if actuel.get('demoAccountPassword') else 'non'}")
            return
        ok = asc.patch(typ, ident, {"demoAccountRequired": True, "demoAccountName": demo}, fatal=False)
        if ok:
            print(f"   compte de démonstration ({ou}) : {demo} ; le mot de passe se tape dans App Store Connect")
        else:
            print(f"   compte de démonstration ({ou}) : Apple veut le nom et le mot de passe ensemble, à saisir dans App Store Connect")


def envoyer_morceaux(operations, octets, nom):
    """Envoie un fichier aux adresses données par Apple (uploadOperations)."""
    for op in operations or []:
        morceau = octets[op["offset"]: op["offset"] + op["length"]]
        ent = {h["name"]: h["value"] for h in op.get("requestHeaders") or []}
        r = requests.request(op["method"], op["url"], headers=ent, data=morceau, timeout=180)
        if r.status_code >= 300:
            raise SystemExit(f"Envoi de {nom} refusé ({r.status_code}) : {r.text[:300]}")


# ---------------------------------------------------------------- Fiche App Store
def captures(asc, loc_id, dossier, type_ecran):
    fichiers = sorted(p for p in dossier.iterdir() if p.suffix.lower() in (".png", ".jpg", ".jpeg"))
    if not fichiers:
        return
    sommes = [hashlib.md5(p.read_bytes()).hexdigest() for p in fichiers]
    sets = asc.tout(f"/appStoreVersionLocalizations/{loc_id}/appScreenshotSets")
    s = next((x for x in sets if x["attributes"].get("screenshotDisplayType") == type_ecran), None)
    if s:
        anciens = asc.tout(f"/appScreenshotSets/{s['id']}/appScreenshots")
        if [x["attributes"].get("sourceFileChecksum") for x in anciens] == sommes:
            print(f"   captures {type_ecran} : déjà à jour ({len(anciens)})")
            return
        for x in anciens:
            asc.req("DELETE", f"/appScreenshots/{x['id']}")
    else:
        s = asc.post("appScreenshotSets", {"screenshotDisplayType": type_ecran},
                     {"appStoreVersionLocalization": lien("appStoreVersionLocalizations", loc_id)})
    for p, somme in zip(fichiers, sommes):
        octets = p.read_bytes()
        c = asc.post("appScreenshots", {"fileName": p.name, "fileSize": len(octets)}, {"appScreenshotSet": lien("appScreenshotSets", s["id"])})
        envoyer_morceaux(c["attributes"].get("uploadOperations"), octets, p.name)
        asc.patch("appScreenshots", c["id"], {"uploaded": True, "sourceFileChecksum": somme})
        print(f"   capture {type_ecran} envoyée : {p.name}")
    # Apple vérifie chaque image : on attend la fin (2 minutes au plus)
    fin = time.time() + 120
    while time.time() < fin:
        cs = asc.tout(f"/appScreenshotSets/{s['id']}/appScreenshots")
        etats = [((x["attributes"].get("assetDeliveryState") or {}).get("state")) for x in cs]
        if all(e == "COMPLETE" for e in etats):
            print(f"   captures {type_ecran} : {len(cs)} acceptées par Apple")
            return
        bad = [x for x in cs if ((x["attributes"].get("assetDeliveryState") or {}).get("state")) == "FAILED"]
        if bad:
            raise SystemExit(f"Capture refusée par Apple : {json.dumps(bad[0]['attributes'].get('assetDeliveryState'), ensure_ascii=False)}")
        time.sleep(8)
    print(f"   captures {type_ecran} : encore en vérification chez Apple ({etats})")


def fiche_app_store(asc, f):
    app = appli(asc, f["bundleId"])
    aid = app["id"]
    loc = f.get("langue", "fr-FR")
    print(f"== Fiche App Store : {app['attributes'].get('name')}")
    if f.get("droitsContenu"):
        asc.patch("apps", aid, {"contentRightsDeclaration": f["droitsContenu"]})
        print("   droits sur le contenu :", f["droitsContenu"])
    info, _ = infos_modifiables(asc, aid)
    fi = f.get("fiche", {})
    rels = {}
    for c in ("primaryCategory", "secondaryCategory"):
        if fi.get(c):
            rels[c] = lien("appCategories", fi[c])
    if rels:
        asc.patch("appInfos", info["id"], rels=rels)
        print("   catégories :", ", ".join(r["data"]["id"] for r in rels.values()))
    attrs = {k: fi[k] for k in ("name", "subtitle", "privacyPolicyUrl", "privacyChoicesUrl") if fi.get(k)}
    if attrs:
        l = next((x for x in asc.tout(f"/appInfos/{info['id']}/appInfoLocalizations") if x["attributes"].get("locale") == loc), None)
        if l:
            asc.patch("appInfoLocalizations", l["id"], attrs)
        else:
            asc.post("appInfoLocalizations", {"locale": loc, **attrs}, {"appInfo": lien("appInfos", info["id"])})
        print("   nom, sous-titre, confidentialité :", ", ".join(attrs))
    if f.get("age"):
        ar = asc.get(f"/appInfos/{info['id']}/ageRatingDeclaration")["data"]
        asc.patch("ageRatingDeclarations", ar["id"], f["age"])
        print("   questionnaire d'âge rempli")
    v, _ = version_en_cours(asc, aid, f.get("version", "1.0"))
    if not v:
        raise SystemExit(f"Version {f.get('version')} introuvable dans App Store Connect.")
    ve = f.get("versionApp", {})
    attrs = {k: ve[k] for k in ("copyright", "releaseType") if ve.get(k)}
    if attrs:
        asc.patch("appStoreVersions", v["id"], attrs)
        print("   copyright et publication :", attrs)
    textes = {k: f["textes"][k] for k in ("description", "keywords", "promotionalText", "supportUrl", "marketingUrl", "whatsNew")
              if f.get("textes", {}).get(k)}
    l = next((x for x in asc.tout(f"/appStoreVersions/{v['id']}/appStoreVersionLocalizations") if x["attributes"].get("locale") == loc), None)
    if not l:
        l = asc.post("appStoreVersionLocalizations", {"locale": loc}, {"appStoreVersion": lien("appStoreVersions", v["id"])})
    if textes:
        asc.patch("appStoreVersionLocalizations", l["id"], textes)
        print("   textes de la page :", ", ".join(textes))
    rv = dict(f.get("relecture") or {})
    if rv:
        demo = rv.pop("compteDemo", None)
        rd = asc.req("GET", f"/appStoreVersions/{v['id']}/appStoreReviewDetail", ok=(200, 404), fatal=False) or {}
        rid = (rd.get("data") or {}).get("id")
        if rid:
            asc.patch("appStoreReviewDetails", rid, rv)
        else:
            rid = asc.post("appStoreReviewDetails", rv, {"appStoreVersion": lien("appStoreVersions", v["id"])})["id"]
        print("   contact et notes pour la relecture")
        compte_demo(asc, "appStoreReviewDetails", rid, (rd.get("data") or {}).get("attributes") or {}, demo, "App Store")
    racine = DOSSIER / "captures"
    if racine.is_dir():
        for d in sorted(x for x in racine.iterdir() if x.is_dir()):
            captures(asc, l["id"], d, d.name)
    if f.get("prix"):
        prix_et_pays(asc, aid, f["prix"])
    print("   ✅ fiche à jour (rien n'est envoyé à la relecture d'Apple)")


def prix_et_pays(asc, aid, p):
    """Prix (gratuit) et pays où l'appli est proposée. Une erreur ici n'arrête pas le reste."""
    if p.get("gratuit"):
        zero = None
        for x in asc.tout(f"/apps/{aid}/appPricePoints", **{"filter[territory]": "FRA"}):
            try:
                if float(x["attributes"].get("customerPrice") or "1") == 0:
                    zero = x
                    break
            except ValueError:
                pass
        if not zero:
            print("  ! prix : point de prix gratuit introuvable")
        else:
            corps = {
                "data": {"type": "appPriceSchedules", "relationships": {
                    "app": lien("apps", aid), "baseTerritory": lien("territories", "FRA"),
                    "manualPrices": {"data": [{"type": "appPrices", "id": "${gratuit}"}]}}},
                "included": [{"type": "appPrices", "id": "${gratuit}", "attributes": {"startDate": None},
                              "relationships": {"appPricePoint": lien("appPricePoints", zero["id"])}}],
            }
            if asc.req("POST", "/appPriceSchedules", corps, fatal=False) is not None:
                print("   prix : gratuit (pays de base : France)")
    exclure = set(p.get("exclure", []))
    av = asc.req("GET", f"/apps/{aid}/appAvailabilityV2", ok=(200, 404), fatal=False) or {}
    avid = (av.get("data") or {}).get("id")
    if avid:
        # déjà réglés : on ne corrige que les pays qui ont changé
        tas = asc.tout(f"https://api.appstoreconnect.apple.com/v2/appAvailabilities/{avid}/territoryAvailabilities",
                       include="territory")
        changes = 0
        for x in tas:
            tid = (((x.get("relationships") or {}).get("territory") or {}).get("data") or {}).get("id")
            veut = tid not in exclure
            if tid and x["attributes"].get("available") != veut:
                if asc.patch("territoryAvailabilities", x["id"], {"available": veut}, fatal=False) is not None:
                    changes += 1
        dispo = sum(1 for x in tas if ((((x.get("relationships") or {}).get("territory") or {}).get("data") or {}).get("id")
                                       not in exclure))
        print(f"   pays : {dispo} sur {len(tas)} ({p.get('pays', '')})" + (f", {changes} corrigé(s)" if changes else ", rien à changer"))
        return
    terr = [t["id"] for t in asc.tout("/territories")]
    corps = {
        "data": {"type": "appAvailabilities", "attributes": {"availableInNewTerritories": True}, "relationships": {
            "app": lien("apps", aid),
            "territoryAvailabilities": {"data": [{"type": "territoryAvailabilities", "id": "${%s}" % t} for t in terr]}}},
        "included": [{"type": "territoryAvailabilities", "id": "${%s}" % t, "attributes": {"available": t not in exclure},
                      "relationships": {"territory": lien("territories", t)}} for t in terr],
    }
    r = asc.req("POST", "https://api.appstoreconnect.apple.com/v2/appAvailabilities", corps, ok=(200, 201), fatal=False)
    if r is not None:
        print(f"   pays : {len(terr) - len(exclure & set(terr))} sur {len(terr)} ({p.get('pays', '')})")


# Capture de relecture : l'écran d'achat montré à Apple, la même pour les deux abonnements.
# Elle se refait avec : node stores/app-store/capture_abonnement.mjs
def capture_relecture(asc, sid, marge="   "):
    """La dépose si elle manque (ou si le dépôt précédent a échoué). Renvoie False en cas d'échec."""
    p = DOSSIER / "captures" / "relecture-abonnement.png"
    r = asc.req("GET", f"/subscriptions/{sid}/appStoreReviewScreenshot", ok=(200, 404), fatal=False)
    if r is None:  # lecture impossible : on ne dépose rien, pour ne pas faire de doublon
        return False
    ancienne = r.get("data")
    if ancienne:
        etat = ((ancienne.get("attributes") or {}).get("assetDeliveryState") or {}).get("state")
        # AWAITING_UPLOAD : place réservée mais fichier jamais arrivé (lancement interrompu)
        if etat not in ("FAILED", "AWAITING_UPLOAD"):
            print(f"{marge}capture de relecture : déjà là ({etat})")
            return True
        if asc.req("DELETE", f"/subscriptionAppStoreReviewScreenshots/{ancienne['id']}", fatal=False) is None:
            return False
        print(f"{marge}capture de relecture : ancienne retirée ({etat})")
    if not p.exists():
        print(f"  ! fichier manquant : {p.relative_to(ROOT)}")
        return False
    octets = p.read_bytes()
    c = asc.post("subscriptionAppStoreReviewScreenshots", {"fileName": p.name, "fileSize": len(octets)},
                 {"subscription": lien("subscriptions", sid)}, fatal=False)
    if c is None:
        return False
    try:
        envoyer_morceaux(c["attributes"].get("uploadOperations"), octets, p.name)
    except (SystemExit, requests.RequestException) as e:
        print(f"  ! {e}")
        return False
    if asc.patch("subscriptionAppStoreReviewScreenshots", c["id"],
                 {"uploaded": True, "sourceFileChecksum": hashlib.md5(octets).hexdigest()}, fatal=False) is None:
        return False
    print(f"{marge}capture de relecture envoyée : {p.name}")
    return True


def etat_abonnement(asc, sid, essais=6, delai=5):
    """L'état chez Apple, relu quelques fois : il met un moment à quitter MISSING_METADATA."""
    for essai in range(essais):
        etat = asc.get(f"/subscriptions/{sid}")["data"]["attributes"].get("state")
        if etat != "MISSING_METADATA" or essai == essais - 1:
            return etat
        time.sleep(delai)


def abonnements(asc, f):
    """Abonnements (achats intégrés) en BROUILLON : groupe, produits, textes, prix, pays.
    Rien n'est mis en vente ni envoyé à la relecture : un abonnement n'est proposé qu'une fois soumis avec une version
    de l'appli, ce qui se fait à la main. Relançable sans doublon (ce qui existe déjà est gardé)."""
    a = f.get("abonnements")
    if not a:
        raise SystemExit("fiche.json : rubrique « abonnements » absente.")
    app = appli(asc, f["bundleId"])
    aid = app["id"]
    loc = f.get("langue", "fr-FR")
    print(f"== Abonnements (brouillon) : {app['attributes'].get('name')}")
    ratés = []
    groupes = asc.tout(f"/apps/{aid}/subscriptionGroups")
    g = next((x for x in groupes if x["attributes"].get("referenceName") == a["groupe"]), None)
    if not g:
        g = asc.post("subscriptionGroups", {"referenceName": a["groupe"]}, {"app": lien("apps", aid)})
        print("   groupe créé :", a["groupe"])
    else:
        print("   groupe déjà là :", a["groupe"])
    gl = asc.tout(f"/subscriptionGroups/{g['id']}/subscriptionGroupLocalizations")
    if not any(x["attributes"].get("locale") == loc for x in gl):
        if asc.post("subscriptionGroupLocalizations", {"locale": loc, "name": a["nomGroupe"]},
                    {"subscriptionGroup": lien("subscriptionGroups", g["id"])}, fatal=False) is None:
            ratés.append("nom du groupe")
    existants = {x["attributes"].get("productId"): x for x in asc.tout(f"/subscriptionGroups/{g['id']}/subscriptions")}
    exclure = set((f.get("prix") or {}).get("exclure", []))
    terr = [t["id"] for t in asc.tout("/territories") if t["id"] not in exclure]
    for niveau, p in enumerate(a["produits"], start=1):
        s = existants.get(p["id"])
        if not s:
            s = asc.post("subscriptions", {"name": p["reference"], "productId": p["id"], "subscriptionPeriod": p["duree"],
                                           "familySharable": False, "groupLevel": niveau, "reviewNote": a.get("noteRelecture", "")},
                         {"group": lien("subscriptionGroups", g["id"])})
            print(f"   abonnement créé : {p['id']} ({p['duree']})")
        else:
            print(f"   abonnement déjà là : {p['id']} ({s['attributes'].get('state')})")
        if s["attributes"].get("state") in ("MISSING_METADATA", "READY_TO_SUBMIT", "DEVELOPER_ACTION_NEEDED"):
            note = a.get("noteRelecture")
            if note and s["attributes"].get("reviewNote") != note and asc.patch("subscriptions", s["id"], {"reviewNote": note}, fatal=False) is None:
                ratés.append(f"note {p['id']}")
            # une seule personne par achat : l'appli ne gère pas les achats groupés (écoles, entreprises), qu'Apple active d'office
            if s["attributes"].get("multiSeatStatus") == "ENABLED" and asc.patch("subscriptions", s["id"], {"multiSeatStatus": "DISABLED"}, fatal=False) is None:
                ratés.append(f"achats groupés {p['id']}")
        sl = asc.tout(f"/subscriptions/{s['id']}/subscriptionLocalizations")
        l = next((x for x in sl if x["attributes"].get("locale") == loc), None)
        if l:
            r = asc.patch("subscriptionLocalizations", l["id"], {"name": p["nom"], "description": p["description"]}, fatal=False)
        else:
            r = asc.post("subscriptionLocalizations", {"locale": loc, "name": p["nom"], "description": p["description"]},
                         {"subscription": lien("subscriptions", s["id"])}, fatal=False)
        if r is None:
            ratés.append(f"texte {p['id']}")
        # prix : point de prix France, puis les mêmes niveaux dans les autres pays (équivalences d'Apple)
        # pays d'abord : Apple refuse un prix (409) dans un pays où l'abonnement n'est pas encore proposé
        av = asc.req("GET", f"/subscriptions/{s['id']}/subscriptionAvailability", ok=(200, 404), fatal=False) or {}
        if not (av.get("data") or {}).get("id"):
            r = asc.post("subscriptionAvailabilities", {"availableInNewTerritories": True},
                         {"subscription": lien("subscriptions", s["id"]),
                          "availableTerritories": {"data": [{"type": "territories", "id": t} for t in terr]}}, fatal=False)
            if r is not None:
                print(f"   pays : {len(terr)}")
            else:
                ratés.append(f"pays {p['id']}")
        # pays qui ont déjà un prix : on ne pose que ceux qui manquent (relancement après un échec partiel)
        deja = {(((x.get("relationships") or {}).get("territory") or {}).get("data") or {}).get("id")
                for x in asc.tout(f"/subscriptions/{s['id']}/prices", include="territory")}
        if all(t in deja for t in terr):
            print(f"   prix déjà posés ({len(deja)} pays)")
        else:
            pp = next((x for x in asc.tout(f"/subscriptions/{s['id']}/pricePoints", **{"filter[territory]": "FRA"})
                       if x["attributes"].get("customerPrice") == p["prixFrance"]), None)
            if not pp:
                print(f"  ! point de prix {p['prixFrance']} € introuvable pour la France")
                ratés.append(f"prix {p['id']}")
            else:
                eq = asc.tout(f"/subscriptionPricePoints/{pp['id']}/equalizations", include="territory")
                points = [("FRA", pp["id"])] + [
                    ((((x.get("relationships") or {}).get("territory") or {}).get("data") or {}).get("id"), x["id"]) for x in eq]
                n = 0
                for t, pid in points:
                    if t not in terr or t in deja:
                        continue
                    r = asc.post("subscriptionPrices", {"startDate": None, "preserveCurrentPrice": False},
                                 {"subscription": lien("subscriptions", s["id"]), "subscriptionPricePoint": lien("subscriptionPricePoints", pid),
                                  "territory": lien("territories", t)}, fatal=False)
                    n += r is not None
                    if r is None:
                        ratés.append(f"prix {p['id']} {t}")
                manque = [t for t in terr if t not in deja and t not in {x for x, _ in points}]
                if manque:
                    print(f"  ! pas de prix équivalent pour : {', '.join(manque)}")
                print(f"   prix : {p['prixFrance']} € en France, {n} pays ajoutés")
        if not capture_relecture(asc, s["id"]):
            ratés.append(f"capture de relecture {p['id']}")
        print(f"   état chez Apple : {etat_abonnement(asc, s['id'])}")
    if ratés:
        raise SystemExit(f"Abonnements préparés en partie ({len(ratés)} échec(s) : {', '.join(ratés[:8])}). Relancer « Abonnements » reprend ce qui manque. Rien n'est mis en vente.")
    print("   ✅ abonnements préparés (rien n'est mis en vente ni envoyé à la relecture)")


def main():
    action = (sys.argv[1] if len(sys.argv) > 1 else "Vérifier").lower()
    for k in ("ASC_KEY_ID", "ASC_ISSUER_ID", "ASC_KEY_P8"):
        if not os.environ.get(k):
            raise SystemExit(f"Secret manquant : {k}")
    asc, f = ASC(), fiche()
    if action.startswith("v"):
        verifier(asc, f)
    elif action.startswith("t"):
        testflight(asc, f)
    elif action.startswith("f"):
        fiche_app_store(asc, f)
    elif action.startswith("a"):
        abonnements(asc, f)
    else:
        raise SystemExit(f"Action inconnue : {action}")


if __name__ == "__main__":
    main()
