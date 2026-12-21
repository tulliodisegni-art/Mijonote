"""Construit le site installable dans _site/ à partir de src/mijonote.html et web/."""
import pathlib, re, shutil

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
    '<script src="vendor/supabase.js"></script><script>window.ACCT_CFG={app:"mijonote",name:"Mijonote",url:"https://vvxkkqcmjrwytagbxdfg.supabase.co",key:"sb_publishable_A-kJQIoJXxdXmjHF8iM40g_RP6myhMo",link:"https://tulliodisegni-art.github.io/Mijonote/",logo:"icons/icon-192.png",privacy:"confidentialite.html",terms:"conditions.html",accent:"#c4492f",onAccent:"#fff",bg:"#fff8ef"};</script><script src="account.js"></script><script src="compte.js"></script>'
    '<script src="shim.js"></script><script src="formule.js"></script><script src="toucher.js" defer></script>'
)
assert html.count("</head>") >= 1
html = html.replace("<title>Mijonote</title>", "", 1)
html = html.replace("</head>", head + "</head>", 1)
# Pour les robots qui ne lancent pas le JavaScript (Google, ChatGPT) : une phrase qui dit à quoi sert l'appli.
html = re.sub(r"(<body[^>]*>)", r"\1<noscript><p>Mijonote, le carnet de recettes de ta famille : une photo, et la recette est recopiée et rangée. Tu peux même en faire un livre imprimé. Une appli OFFICINA DISEGNI.</p></noscript>", html, count=1)
(out / "index.html").write_text(html, encoding="utf-8")
print("ok", out / "index.html", len(html))
