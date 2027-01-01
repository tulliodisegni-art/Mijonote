"""Construit le site installable dans _site/ à partir de src/mijonote.html et web/."""
import json, pathlib, re, shutil

root = pathlib.Path(__file__).resolve().parent.parent
out = root / "_site"
shutil.rmtree(out, ignore_errors=True)
shutil.copytree(root / "web", out)

html = (root / "src" / "mijonote.html").read_text(encoding="utf-8")
html = html.replace('"/_blob/"', '"_blob/"')
html = html.replace("<html>", '<html lang="fr">', 1)
html = re.sub(r'<link rel="apple-touch-icon" href="data:[^"]*">', "", html)
head = (
    '<script src="native.js"></script>'
    '<link rel="manifest" href="manifest.webmanifest">'
    '<title>Mijonote – Le carnet de recettes de ta famille</title>'
    '<link rel="canonical" href="https://tulliodisegni-art.github.io/Mijonote/">'
    '<link rel="icon" href="icons/icon-192.png">'
    '<script type="application/ld+json">{"@context": "https://schema.org", "@type": "WebApplication", "name": "Mijonote", "url": "https://tulliodisegni-art.github.io/Mijonote/", "applicationCategory": "LifestyleApplication", "operatingSystem": "iOS, Android, Web", "inLanguage": "fr", "description": "Le carnet de recettes de famille : photographiez une recette, elle est recopiée et rangée, puis imprimez votre livre.", "offers": {"@type": "Offer", "price": "0", "priceCurrency": "EUR"}, "publisher": {"@type": "Organization", "name": "OFFICINA DISEGNI", "url": "https://officinadisegni.fr/"}}</script>'
    '<meta name="description" content="Le carnet de recettes de ta famille : une photo, et la recette est recopiée et rangée. Tu peux même en faire un livre.">'
    '<meta property="og:type" content="website"><meta property="og:locale" content="fr_FR">'
    '<meta property="og:title" content="Mijonote – Carnet de recettes">'
    '<meta property="og:description" content="Le carnet de recettes de ta famille : une photo, et la recette est recopiée et rangée. Tu peux même en faire un livre.">'
    '<meta property="og:url" content="https://tulliodisegni-art.github.io/Mijonote/">'
    '<meta property="og:image" content="https://tulliodisegni-art.github.io/Mijonote/icons/icon-512.png"><meta name="twitter:card" content="summary">'
    '<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">'
    '<meta name="theme-color" content="#b8402c">'
    '<meta name="apple-mobile-web-app-capable" content="yes">'
    '<meta name="mobile-web-app-capable" content="yes">'
    '<meta name="apple-mobile-web-app-title" content="Mijonote">'
    '<meta name="apple-mobile-web-app-status-bar-style" content="default">'
    '<script>window.GATE_CFG={app:"mijonote",name:"Mijonote",pitch:"Le carnet de recettes de ta famille : une photo, et la recette est recopiée et rangée.",url:"https://vvxkkqcmjrwytagbxdfg.supabase.co",key:"sb_publishable_A-kJQIoJXxdXmjHF8iM40g_RP6myhMo",link:"https://tulliodisegni-art.github.io/Mijonote/",logo:"icons/icon-192.png",accent:"#c4492f",onAccent:"#fff",bg:"#fff8ef",isOwner:function(){try{return JSON.parse(localStorage.getItem("mj_owner")||"false")===true}catch(e){return false}}};</script><script src="gate.js"></script><script src="mesure.js"></script>'
    '<script src="vendor/supabase.js"></script><script>window.ACCT_CFG={app:"mijonote",name:"Mijonote",url:"https://vvxkkqcmjrwytagbxdfg.supabase.co",key:"sb_publishable_A-kJQIoJXxdXmjHF8iM40g_RP6myhMo",link:"https://tulliodisegni-art.github.io/Mijonote/",logo:"icons/icon-192.png",privacy:"confidentialite.html",terms:"conditions.html",privacyEn:"privacy.html",termsEn:"terms.html",accent:"#c4492f",onAccent:"#fff",bg:"#fff8ef"};</script><script src="account.js"></script><script src="compte.js"></script>'
    '<script src="shim.js"></script><script src="appareil.js"></script><script src="retractation.js"></script><script src="formule.js"></script><script src="nutri.js"></script><script src="toucher.js" defer></script><script src="anim.js" defer></script>'
)
assert html.count("</head>") >= 1
html = html.replace("<title>Mijonote</title>", "", 1)
html = html.replace("</head>", head + "</head>", 1)
# Pour les robots qui ne lancent pas le JavaScript (Google, ChatGPT) : une phrase qui dit à quoi sert l'appli.
# Questions fréquentes : des réponses courtes que Google, Siri ou ChatGPT peuvent reprendre telles quelles.
FAQ = [
    ("Qu'est-ce que Mijonote ?", "Mijonote est un carnet de recettes de famille. On prend en photo une recette ou on colle un lien, et la recette est recopiée et rangée dans le carnet."),
    ("Peut-on faire un livre de recettes avec Mijonote ?", "Oui. Mijonote met les recettes en page dans un PDF, prêt à faire imprimer et relier. Après le lancement, le livre fera partie de Mijonote+, la formule payante."),
    ("Mijonote est-elle gratuite ?", "Pendant la phase de test, rien n'est payant. Ensuite, une version gratuite limitée à 5 lectures de recettes par mois est prévue, et une formule payante, Mijonote+, pour en avoir davantage."),
    ("Où télécharger Mijonote ?", "Mijonote n'est pas encore sur l'App Store ni sur Google Play : elle est en phase de test. Sur iPhone, on l'installe avec TestFlight, l'appli de test d'Apple ; sur Android, la version de test s'obtient sur demande. Sur le web, elle s'ouvre pour l'instant sur invitation."),
]
_esc = lambda t: t.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
faq_html = "".join(f"<h2>{_esc(q)}</h2><p>{_esc(a)}</p>" for q, a in FAQ)
faq_ld = json.dumps({"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [
    {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in FAQ]}, ensure_ascii=False).replace("</", "<\\/")
html = html.replace("</head>", '<script type="application/ld+json">' + faq_ld + "</script></head>", 1)
noscript = "<noscript><p>Mijonote, le carnet de recettes de ta famille : une photo, et la recette est recopiée et rangée. Tu peux même en faire un livre imprimé. Une appli OFFICINA DISEGNI.</p>" + faq_html + "</noscript>"
html = re.sub(r"(<body[^>]*>)", lambda m: m.group(1) + noscript, html, count=1)
(out / "index.html").write_text(html, encoding="utf-8")
print("ok", out / "index.html", len(html))
