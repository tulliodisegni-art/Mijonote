/* Mijonote : fonctionne hors ligne et affiche les photos stockées sur l'appareil. */
const CACHE="mijonote-v102";
const TH="mijonote-vignettes";
const SHELL=["./","index.html","shim.js","toucher.js","anim.js","gate.js","native.js","mesure.js","account.js","compte.js","appareil.js","retractation.js","formule.js","nutri.js","ciqual.json","sauces.json","vendor/supabase.js","vendor/fonts/fonts.css","manifest.webmanifest","confidentialite.html","conditions.html","privacy.html","terms.html","mentions-legales.html","legal.css","icons/icon-192.png","icons/icon-512.png","icons/apple-touch-icon.png"];
self.addEventListener("install",e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting()))});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE&&k!==TH).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
function blob(id){
  return new Promise((ok,ko)=>{
    const r=indexedDB.open("mijonote",1);
    r.onupgradeneeded=()=>{const d=r.result;if(!d.objectStoreNames.contains("docs"))d.createObjectStore("docs");if(!d.objectStoreNames.contains("blobs"))d.createObjectStore("blobs")};
    r.onerror=()=>ko(r.error);
    r.onsuccess=()=>{const g=r.result.transaction("blobs").objectStore("blobs").get(id);g.onsuccess=()=>ok(g.result);g.onerror=()=>ko(g.error)};
  });
}
// Vignette d'une photo (listes du carnet) : 480 px au plus, faite une fois puis gardée dans le cache « vignettes ».
// Sans elle, chaque carte décodait la photo entière (1600 x 1200) : 62 photos = plus de 450 Mo de mémoire.
async function vignette(id,req){
  const c=await caches.open(TH),key=new Request(req.url.split("#")[0]);
  const hit=await c.match(key);if(hit)return hit;
  const b=await blob(id);if(!b)return new Response("",{status:404});
  if(!/^image\//.test(b.type||"")||typeof OffscreenCanvas==="undefined")throw new Error("pas d'image");
  const bm=await createImageBitmap(b),k=Math.min(1,480/Math.max(bm.width,bm.height)),w=Math.max(1,Math.round(bm.width*k)),h=Math.max(1,Math.round(bm.height*k));
  const cv=new OffscreenCanvas(w,h);cv.getContext("2d").drawImage(bm,0,0,w,h);bm.close&&bm.close();
  const out=await cv.convertToBlob({type:"image/jpeg",quality:.82});
  const r=new Response(out,{headers:{"content-type":"image/jpeg","cache-control":"no-store"}});
  await c.put(key,r.clone());return r;
}
self.addEventListener("fetch",e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=="GET")return;
  const i=u.pathname.indexOf("/_blob/");
  if(u.origin===location.origin&&i>=0){
    const id=decodeURIComponent(u.pathname.slice(i+7));
    const full=()=>blob(id).then(b=>b?new Response(b,{headers:{"content-type":b.type||"application/octet-stream","cache-control":"no-store"}}):new Response("",{status:404})).catch(()=>new Response("",{status:404}));
    e.respondWith(u.searchParams.has("th")?vignette(id,e.request).catch(full):full());
    return;
  }
  const cdn=/^(cdnjs\.cloudflare\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)$/.test(u.hostname);
  if(u.origin!==location.origin&&!cdn)return;
  // Réseau d'abord (pour avoir la dernière version), mais sans attendre plus de 1,5 s quand le réseau est très lent :
  // la copie gardée s'affiche alors tout de suite, et la réponse du réseau met la copie à jour pour la fois suivante.
  // (avant : jusqu'à 6 s d'écran vide sur une connexion faible, alors que tout était déjà sur le téléphone)
  const cached=()=>caches.match(e.request,{ignoreSearch:u.origin===location.origin}).then(r=>r||(e.request.mode==="navigate"?caches.match("index.html"):undefined));
  const net=fetch(e.request);
  e.waitUntil(net.then(r=>{if(r.ok||r.type==="opaque"){const c=r.clone();return caches.open(CACHE).then(x=>x.put(e.request,c))}}).catch(()=>{}));
  e.respondWith(new Promise(ok=>{
    let done=false;const give=r=>{if(!done&&r){done=true;ok(r)}};
    const t=setTimeout(()=>cached().then(give),1500);
    net.then(r=>{clearTimeout(t);give(r)}).catch(()=>{clearTimeout(t);cached().then(r=>{give(r||Response.error())})});
  }));
});
