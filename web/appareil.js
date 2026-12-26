/* Un essai gratuit par téléphone, pas par adresse mail (26/12/2026, Tullio : on ne doit pas pouvoir refaire les
   7 jours gratuits en créant de nouvelles adresses).
   - iPhone : un numéro tiré au hasard une fois, gardé dans le trousseau (Keychain) ; il survit à la désinstallation.
   - Android : l'identifiant Android de l'appli (ANDROID_ID) ; il survit à la réinstallation, change après une remise à zéro.
   On n'envoie au serveur qu'une empreinte SHA-256 de cet identifiant, jamais l'identifiant lui-même.
   Sur le site (navigateur) : rien, Appareil.empreinte() rend null. */
(function () {
  const SEL = "mijonote";               // propre à l'appli : la même empreinte ne sert pas d'une appli à l'autre
  const CLE = "appareil_essai";
  const C = window.Capacitor;
  const natif = () => { try { return !!(C && C.isNativePlatform && C.isNativePlatform()); } catch (e) { return false; } };
  const plugin = (n) => (C.Plugins && C.Plugins[n]) || (C.registerPlugin ? C.registerPlugin(n) : null);
  let promesse = null;

  async function brut() {
    const p = C.getPlatform();
    if (p === "android") {
      const r = await plugin("Device").getId();
      return r && r.identifier;
    }
    if (p === "ios") {
      const S = plugin("SecureStorage");
      let r = null;
      try { r = await S.internalGetItem({ prefixedKey: CLE }); } catch (e) { r = null; }   // clé absente : on la crée
      if (r && r.data) return r.data;
      const v = crypto.randomUUID();
      await S.internalSetItem({ prefixedKey: CLE, data: v, sync: false });
      return v;
    }
    return null;
  }

  async function calcul() {
    const id = await brut();
    if (!id || id === "unknown") return null;
    const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(SEL + ":" + id));
    return Array.from(new Uint8Array(h), (b) => b.toString(16).padStart(2, "0")).join("");
  }

  function empreinte() {
    if (!natif()) return Promise.resolve(null);
    if (!promesse) promesse = calcul().catch(() => { promesse = null; return null; });
    return promesse;
  }

  window.Appareil = { empreinte };
})();
