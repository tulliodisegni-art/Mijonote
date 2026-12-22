#!/usr/bin/env python3
"""Retours TestFlight (captures commentées + plantages) des 3 applis, chiffrés.

Lit, pour Mijonote, Jobolino et Cozy Spots, les retours envoyés par les testeurs depuis l'appli TestFlight
(API App Store Connect : betaFeedbackScreenshotSubmissions et betaFeedbackCrashSubmissions), télécharge les
captures et les journaux de plantage, puis range le tout dans retours.tar.age, chiffré avec la clé publique
« sauvegardes » (seule la clé privée de Tullio l'ouvre). Le dépôt est public : le journal n'affiche que des
nombres, jamais un nom, une adresse, un commentaire ou une capture.
"""
import json
import os
import subprocess
import sys
import tarfile
from pathlib import Path

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent))
from app_store import ASC  # noqa: E402

APPS = {"Mijonote": "6849046727", "Jobolino": "6849047732", "Cozy Spots": "6849047914"}
CLE_PUBLIQUE = os.environ.get("CLE_PUBLIQUE_RETOURS", "age15hz8e8rmcuafgxxsrgdn6dslughlj25vymky380hzu2ch50vjs8sjzaxfy")
SORTIE = Path("retours")


def main():
    asc = ASC()
    SORTIE.mkdir(exist_ok=True)
    total = {}
    for nom, ident in APPS.items():
        dossier = SORTIE / nom.replace(" ", "-")
        dossier.mkdir(exist_ok=True)
        captures = asc.req("GET", f"/apps/{ident}/betaFeedbackScreenshotSubmissions",
                           params={"limit": 200, "include": "build"}, fatal=False) or {}
        plantages = asc.req("GET", f"/apps/{ident}/betaFeedbackCrashSubmissions",
                            params={"limit": 200, "include": "build"}, fatal=False) or {}
        (dossier / "captures.json").write_text(json.dumps(captures, ensure_ascii=False, indent=1))
        (dossier / "plantages.json").write_text(json.dumps(plantages, ensure_ascii=False, indent=1))
        for i, item in enumerate(captures.get("data", [])):
            for j, img in enumerate((item.get("attributes") or {}).get("screenshots") or []):
                try:
                    r = requests.get(img["url"], timeout=60)
                    if r.ok:
                        (dossier / f"capture-{i + 1}-{j + 1}.jpg").write_bytes(r.content)
                except Exception:
                    pass
        for i, item in enumerate(plantages.get("data", [])):
            log = asc.req("GET", f"/betaFeedbackCrashSubmissions/{item['id']}/crashLog", fatal=False)
            if log:
                (dossier / f"plantage-{i + 1}.json").write_text(json.dumps(log, ensure_ascii=False, indent=1))
        total[nom] = (len(captures.get("data", [])), len(plantages.get("data", [])))
        print(f"{nom} : {total[nom][0]} retour(s) avec capture, {total[nom][1]} plantage(s)")
    with tarfile.open("retours.tar", "w") as t:
        t.add(SORTIE)
    subprocess.run(["age", "-r", CLE_PUBLIQUE, "-o", "retours.tar.age", "retours.tar"], check=True)
    os.remove("retours.tar")
    subprocess.run(["rm", "-rf", str(SORTIE)], check=True)
    print("Fichier chiffré prêt : retours.tar.age")


if __name__ == "__main__":
    main()
