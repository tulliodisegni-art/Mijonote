/* Mijonote, version installable : remplace window.claude (base de données, photos, IA, téléchargements)
   par des équivalents locaux. Tout reste sur l'appareil ; l'IA passe par la clé Anthropic de la personne. */
(()=>{
"use strict";
window.MJ_PWA=true;
const KEY="mj_aikey";
const getKey=()=>{try{return localStorage.getItem(KEY)||""}catch{return ""}};
window.MJ={hasKey:()=>!!getKey(),setKey:k=>{try{k?localStorage.setItem(KEY,k.trim()):localStorage.removeItem(KEY)}catch{}}};

/* ---------- IndexedDB ---------- */
const idb=new Promise((ok,ko)=>{
  const r=indexedDB.open("mijonote",1);
  r.onupgradeneeded=()=>{const d=r.result;if(!d.objectStoreNames.contains("docs"))d.createObjectStore("docs");if(!d.objectStoreNames.contains("blobs"))d.createObjectStore("blobs")};
  r.onsuccess=()=>ok(r.result);r.onerror=()=>ko(r.error);
});
const tx=(store,mode,fn)=>idb.then(d=>new Promise((ok,ko)=>{const t=d.transaction(store,mode);const res=fn(t.objectStore(store));t.oncomplete=()=>ok(res&&"result" in res?res.result:undefined);t.onerror=()=>ko(t.error);t.onabort=()=>ko(t.error)}));

/* ---------- db : collections / documents ---------- */
const clone=v=>v==null?v:JSON.parse(JSON.stringify(v));
const isObj=v=>v&&typeof v==="object"&&!Array.isArray(v);
const rid=n=>{const c="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789",a=crypto.getRandomValues(new Uint8Array(n));return Array.from(a,x=>c[x%62]).join("")};
let cache=null;
const loadAll=()=>cache||(cache=idb.then(d=>new Promise((ok,ko)=>{
  const m=new Map(),t=d.transaction("docs","readonly"),cur=t.objectStore("docs").openCursor();
  cur.onsuccess=()=>{const c=cur.result;if(c){m.set(c.key,c.value);c.continue()}else ok(m)};cur.onerror=()=>ko(cur.error);
})));
const subs=new Map();// coll -> Set(fn) ; "coll/id" -> Set(fn)
const snapColl=(m,coll)=>{const p=coll+"/",docs=[];for(const [k,v] of m)if(k.startsWith(p)&&!k.slice(p.length).includes("/")){const id=k.slice(p.length),d=clone(v);docs.push({id,exists:true,data:()=>clone(d)})}return {docs,size:docs.length,empty:!docs.length}};
const snapDoc=(m,key)=>{const id=key.split("/").pop(),v=m.get(key);return {id,exists:v!==undefined,data:()=>v===undefined?undefined:clone(v)}};
function notify(key){
  const coll=key.slice(0,key.lastIndexOf("/"));
  loadAll().then(m=>{
    for(const fn of subs.get(coll)||[])setTimeout(()=>fn(snapColl(m,coll)));
    for(const fn of subs.get(key)||[])setTimeout(()=>fn(snapDoc(m,key)));
  });
}
/* Documents gardés sur l'appareil seulement : les goûts (régime, allergies = données de santé) ne partent jamais sur le compte. */
const LOCAL_DOCS=new Set(["reglages/gouts"]);
const isLocalDoc=k=>LOCAL_DOCS.has(k);
// clés modifiées sur ce téléphone depuis le début de la synchro en cours : la copie en ligne, lue avant, est plus ancienne
// et ne doit pas les écraser (avant : une note tapée pendant une synchro disparaissait, puis était perdue en ligne aussi)
const dirty=new Set();
// fields : les champs du haut réellement changés (update) ; absent = la recette entière (création, remplacement)
async function write(key,val,fields){
  dirty.add(key);
  const m=await loadAll(),avant=m.get(key);
  // écriture refusée (téléphone plein) : la mémoire revient à l'état d'avant, sinon une recette « pas enregistrée » s'affichait
  const retour=e=>{if(m.get(key)===val){if(avant===undefined)m.delete(key);else m.set(key,avant)}throw e};
  if(val===undefined){m.delete(key);await tx("docs","readwrite",s=>s.delete(key)).catch(retour)}
  else{val=clone(val);m.set(key,val);await tx("docs","readwrite",s=>s.put(val,key)).catch(retour)}
  notify(key);
  if(window.Account&&!isLocalDoc(key))window.Account.push(key,val,fields);
}
// champs du haut qui diffèrent : seuls eux partent en ligne, pour ne pas écraser ce qu'un autre appareil a changé entre-temps
const champs=(a,b)=>[...new Set([...Object.keys(a||{}),...Object.keys(b||{})])].filter(k=>stab(a&&a[k])!==stab(b&&b[k]));
function deepMerge(a,b){const o=isObj(a)?{...a}:{};for(const k in b)o[k]=isObj(b[k])&&isObj(o[k])?deepMerge(o[k],b[k]):b[k];return o}
function sub(key,fn,init){let set=subs.get(key);if(!set)subs.set(key,set=new Set());set.add(fn);loadAll().then(m=>{if(set.has(fn))fn(init(m))});return ()=>set.delete(fn)}
function docRef(coll,id){
  id=id||rid(20);const key=coll+"/"+id;
  return {id,path:key,
    get:async()=>snapDoc(await loadAll(),key),
    set:async(d,o)=>{const m=await loadAll(),cur=m.get(key);await write(key,o&&o.merge?deepMerge(cur,d):d,o&&o.merge&&cur!==undefined?champs(cur,deepMerge(cur,d)):undefined)},
    update:async d=>{const m=await loadAll();const cur=m.get(key);if(cur===undefined){const e=new Error("Document introuvable");e.code="not_found";throw e}
      const v=clone(cur);for(const [p,x] of Object.entries(d)){const parts=p.split(".");let o=v;for(let i=0;i<parts.length-1;i++){if(!isObj(o[parts[i]]))o[parts[i]]={};o=o[parts[i]]}if(x===undefined)delete o[parts.at(-1)];else o[parts.at(-1)]=x}
      await write(key,v,champs(cur,v))},
    delete:async()=>write(key,undefined),
    onSnapshot:(fn,err)=>sub(key,fn,m=>snapDoc(m,key)),
    collection:n=>collRef(key+"/"+n)};
}
function collRef(coll){
  return {id:coll.split("/").pop(),path:coll,
    doc:id=>docRef(coll,id),
    add:async d=>{const r=docRef(coll);await r.set(d);return r},
    get:async()=>snapColl(await loadAll(),coll),
    onSnapshot:(fn,err)=>sub(coll,fn,m=>snapColl(m,coll))};
}
const db=Object.freeze({collection:collRef,doc:p=>{const i=p.lastIndexOf("/");return docRef(p.slice(0,i),p.slice(i+1))}});

/* ---------- assets : photos stockées sur l'appareil, servies par le service worker sous _blob/<id> ---------- */
const hex=n=>Array.from(crypto.getRandomValues(new Uint8Array(n)),b=>b.toString(16).padStart(2,"0")).join("");
const assets=Object.freeze({
  upload:async(blob,o)=>{
    // o.id : garder l'identifiant d'origine (restauration d'une sauvegarde) ; déjà là, rien n'est recopié ni renvoyé
    const keep=o&&typeof o.id==="string"&&/^[0-9a-f]{32}$/.test(o.id)?o.id:null;
    if(keep){const ex=await tx("blobs","readonly",s=>s.get(keep));if(ex)return {id:keep,url:"_blob/"+keep,sizeBytes:ex.size,contentType:ex.type}}
    const id=keep||hex(16),type=(o&&o.type)||blob.type||"application/octet-stream";const b=blob.type===type?blob:new Blob([blob],{type});await tx("blobs","readwrite",s=>s.put(b,id));if(window.Account&&window.Account.user)window.Account.putBlob(id,b).catch(()=>{});return {id,url:"_blob/"+id,sizeBytes:b.size,contentType:type}},
  delete:async id=>{await tx("blobs","readwrite",s=>s.delete(id));if(window.Account&&window.Account.user)window.Account.delBlob(id).catch(()=>{})},
  list:async()=>({assets:[],usage:null})
});

/* ---------- compte : sauvegarde en ligne (recettes, photos, préférences) et récupération sur un autre appareil ---------- */
/* Réglages recopiés sur le compte. Le profil (prénom, téléphone), les adresses, les magasins, les habitudes et les goûts
   (régime, allergies, objectif : des données de santé) restent sur le téléphone : ils ne partent plus en ligne (RGPD, 2026-12). */
// la langue reste propre à chaque téléphone (un couple sur un même compte : l'un en anglais, l'autre en français)
const LSYNC=["famwho","livre","auteur","auteurLivre","source","type"];
const LOCAL_ONLY=["profil","gouts","habits","shopcfg","shopfavs"];
window.MJ_LSYNC=LSYNC;
let syncing=null;
// nouvel appareil (aucune recette ici, jamais synchronisé) : l'appli montre des blocs gris au lieu de « carnet vide »
let arriveeT=0;
function arrivee(on,ko){if(!on)clearTimeout(arriveeT);if(!on&&!window.MJ.arrivee)return;window.MJ.arrivee=on;window.MJ.arriveeKo=!!ko;document.dispatchEvent(new Event("mj-arrivee"))}
const LSK=()=>"acct.mijonote."+(window.Account&&window.Account.user?window.Account.user.id:"x");
const lsGet=(k,d)=>{try{const v=localStorage.getItem(k);return v==null?d:JSON.parse(v)}catch{return d}};
const lsSet=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{}};
let lastSync=0;
// JSON aux clés triées : la base en ligne range les clés à sa façon, une recette identique ne doit pas compter comme changée
const stab=v=>JSON.stringify(v,(k,x)=>x&&typeof x==="object"&&!Array.isArray(x)?Object.keys(x).sort().reduce((o,n)=>(o[n]=x[n],o),{}):x);
window.mjStab=stab;
const hashKeys=a=>{let h=5381;for(const c of a.sort().join("|"))h=(h*33+c.charCodeAt(0))>>>0;return h.toString(36)+"."+a.length};
function syncAccount(){
  const Acc=window.Account;if(!Acc||syncing)return syncing;
  syncing=(async()=>{await Acc.ready;
    // plus connecté (session expirée, réseau coupé) : on ne touche à rien sur le téléphone
    let session=null;try{session=(await Acc.sb.auth.getSession()).data.session}catch{}
    // jamais synchronisé et carnet vide ici : sans session on n'a pas eu de réponse, on le dit (au lieu de « carnet vide »)
    if(!session){if(Acc.user&&Acc.isFirstSync()&&![...(await loadAll()).keys()].some(k=>k.startsWith("recettes/"))){arrivee(true);arrivee(false,true)}return}
    const m=await loadAll();dirty.clear();
    if(Acc.isFirstSync()&&![...m.keys()].some(k=>k.startsWith("recettes/"))){arrivee(true);clearTimeout(arriveeT);arriveeT=setTimeout(()=>arrivee(false,true),20000)}
    await Acc.flush();const remote=await Acc.pullAll();const rmap=new Map(remote.map(r=>[r.key,r.data]));const pend=new Set(Acc.pending());const changed=[];let lsChanged=false;
    const first=Acc.isFirstSync();
    if(window.MJ.arriveeKo){window.MJ.arriveeKo=false;document.dispatchEvent(new Event("mj-arrivee"))} // vraie réponse du compte
    // une ancienne copie en ligne des goûts (avant décembre 2026) : effacée, et jamais recopiée ici
    for(const k of LOCAL_DOCS)if(rmap.has(k)){Acc.push(k,undefined);rmap.delete(k)}
    if(first){for(const [k,v] of m)if(!rmap.has(k)&&!isLocalDoc(k))Acc.push(k,v);
      for(const k of LSYNC){const v=localStorage.getItem(k);if(v!=null&&!rmap.has("ls/"+k))try{Acc.push("ls/"+k,JSON.parse(v))}catch{}}
      await Acc.flush()}
    // effacements faits sur un autre appareil : seulement si la réponse est fiable, et quelques-uns à la fois (jamais tout d'un coup)
    else if(rmap.size){
      // Une clé vue en ligne à la synchro d'avant et absente maintenant = effacée sur un autre appareil : on l'efface ici aussi.
      // Une clé jamais vue en ligne = créée ici sans être partie (réseau coupé…) : on la renvoie.
      // Garde-fou : si la réponse a perdu plus de la moitié des clés d'un coup, elle n'est pas fiable et on n'efface rien.
      const known=lsGet(LSK()+".keys",null),seen=new Set(known||[]);
      const gone=[...m.keys()].filter(k=>!rmap.has(k)&&!pend.has(k)&&!dirty.has(k)&&!isLocalDoc(k));
      // première synchro avec cette version : pas encore de liste, on garde l'ancienne règle (3 effacements au plus, rien de renvoyé)
      const del=known?gone.filter(k=>seen.has(k)):gone.length<=3?gone:[],send=known?gone.filter(k=>!seen.has(k)):[];
      // Une réponse « pas fiable » qui revient à l'identique à une synchro suivante, au moins 10 minutes plus tard, est vraie :
      // on a vraiment effacé beaucoup de recettes sur l'autre appareil (avant : ces effacements n'arrivaient jamais ici).
      let trust=del.length<=3||rmap.size>=seen.size/2;
      if(!trust){const h=hashKeys([...rmap.keys()]),sus=lsGet(LSK()+".suspect",null);
        if(sus&&sus.h===h&&Date.now()-sus.at>=6e5)trust=true;else if(!sus||sus.h!==h)lsSet(LSK()+".suspect",{h,at:Date.now()})}
      if(trust)try{localStorage.removeItem(LSK()+".suspect")}catch{}
      if(trust)for(const k of del){m.delete(k);await tx("docs","readwrite",s=>s.delete(k));changed.push(k)}
      for(const k of send)Acc.push(k,m.get(k));
      if(send.length)await Acc.flush();
    }
    else return;
    // les réglages qui restent sur le téléphone : on retire leur ancienne copie en ligne
    for(const n of LOCAL_ONLY)if(rmap.has("ls/"+n)){Acc.push("ls/"+n,undefined);rmap.delete("ls/"+n)}
    for(const [k,v] of rmap){if(pend.has(k)||dirty.has(k))continue;
      if(k.startsWith("ls/")){const n=k.slice(3);if(!LSYNC.includes(n))continue;const cur=localStorage.getItem(n),nv=JSON.stringify(v);if(cur!==nv){try{localStorage.setItem(n,nv)}catch{}lsChanged=true}continue}
      if(stab(m.get(k))!==stab(v)){m.set(k,v);await tx("docs","readwrite",s=>s.put(v,k));changed.push(k)}}
    Acc.markSynced();window.MJ.syncedAt=Date.now();{const pn=new Set(Acc.pending());lsSet(LSK()+".keys",[...new Set([...rmap.keys(),...m.keys()])].filter(k=>!k.startsWith("ls/")&&!isLocalDoc(k)&&(rmap.has(k)||!pn.has(k))))}lastSync=Date.now();changed.forEach(notify);if(lsChanged||changed.length)document.dispatchEvent(new Event("mj-sync"));
    setTimeout(()=>arrivee(false),150);
    // photos : on envoie celles qui manquent en ligne, on récupère celles qui manquent ici
    const local=await tx("blobs","readonly",s=>s.getAllKeys());const online=new Set(await Acc.listBlobs());
    for(const id of local)if(!online.has(id)){const b=await tx("blobs","readonly",s=>s.get(id));if(b)await Acc.putBlob(id,b).catch(()=>{})}
    // fenêtre « Partager » de l'iPhone : pas tout le carnet en photos (mémoire de l'extension), native.js prend celles qu'on montre
    const have=new Set(local);if(!window.MJ_FENETRE)for(const id of online)if(!have.has(id)){const b=await Acc.getBlob(id);if(b){await tx("blobs","readwrite",s=>s.put(b,id));revoirPhotos()}}
  // arrêté avant la fin (réseau coupé) alors qu'on attendait le carnet : on le dit, avec « Réessayer »
  })().then(()=>true,()=>false).then(fini=>{if(!fini)arrivee(false,true);syncing=null});
  return syncing;
}
// une photo affichée avant d'être arrivée reste cassée (2e appareil) : on la redemande dès qu'on en reçoit une
let revoirT=0;function revoirPhotos(){if(!revoirT)revoirT=setTimeout(()=>{revoirT=0;revoirPhotosNow()},500)} // une fois par demi-seconde au plus, pas après chacune des photos
function revoirPhotosNow(){document.querySelectorAll('img[src*="_blob/"]').forEach(i=>{if(i.complete&&!i.naturalWidth){i.parentNode&&i.parentNode.classList.remove("miss");const s=i.getAttribute("src");i.removeAttribute("src");i.setAttribute("src",s)}})} // l'enlever d'abord : WebKit ignore une adresse inchangée
/* ---------- ménage des photos : une photo qui n'est plus citée par aucune recette, aucun livre, aucun brouillon
   pendant 7 jours de suite est effacée du téléphone et du compte (avant : une recette supprimée gardait ses photos pour toujours).
   Une fois par jour au plus, après la synchro ; les 7 jours laissent le temps à « Annuler » et aux autres appareils. ---------- */
async function gcBlobs(){
  if(window.MJ_FENETRE)return; // la fenêtre n'a qu'une partie des photos : le ménage se fait dans l'appli
  try{
    const now=Date.now();if(now-lsGet("mj_gc_at",0)<864e5)return;
    // connecté : seulement juste après une synchro réussie et sans changement en attente (sinon une recette pas encore reçue ferait croire qu'une photo ne sert plus)
    const A=window.Account;if(A&&A.user&&(now-lastSync>3e5||A.pending().length))return;lsSet("mj_gc_at",now);
    const m=await loadAll();if(!m.size)return;
    let text="";for(const v of m.values())text+=JSON.stringify(v);
    try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k!=="mj_orph")text+=localStorage.getItem(k)||""}}catch{}
    const ids=await tx("blobs","readonly",s=>s.getAllKeys());
    const cand=lsGet("mj_orph",{})||{},next={};
    for(const id of ids){if(text.includes(String(id)))continue;next[id]=cand[id]||now}
    const old=Object.keys(next).filter(id=>now-next[id]>7*864e5);
    for(const id of old){try{await tx("blobs","readwrite",s=>s.delete(id))}catch{}
      if(window.Account&&window.Account.user)try{await window.Account.delBlob(id)}catch{}delete next[id]}
    lsSet("mj_orph",next);
  }catch{}
}
// au retour dans l'appli, une synchro au plus toutes les 2 minutes (avant : tout le carnet était relu à chaque retour)
// une recette bien partie en ligne est « connue » : si un autre téléphone la supprime avant notre prochaine synchro,
// elle sera effacée ici aussi au lieu d'être renvoyée (avant : créée ici, supprimée là-bas, elle revenait)
document.addEventListener("acct-envoye",e=>{const k=e.detail;if(!k||k.startsWith("ls/"))return;const l=lsGet(LSK()+".keys",null);if(l&&!l.includes(k)){l.push(k);lsSet(LSK()+".keys",l)}});
window.MJ._sync=syncAccount;window.MJ._gc=gcBlobs; // pour les essais automatiques
setTimeout(()=>{(window.Account?(syncAccount()||Promise.resolve()):Promise.resolve()).then(gcBlobs)},20000);
if(window.Account){syncAccount();document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"&&Date.now()-lastSync>30000)syncAccount()});
  // appli laissée ouverte à l'écran (tablette dans la cuisine) : on reprend aussi ce qui a changé ailleurs, toutes les 5 minutes,
  // pour ne pas renvoyer plus tard une vieille version d'une recette corrigée sur l'autre appareil (2e jugement, point 17)
  setInterval(()=>{if(document.visibilityState==="visible"&&navigator.onLine!==false&&Date.now()-lastSync>12e4)syncAccount()},6e4)}
if(window.Account&&window.Account.setReader)window.Account.setReader(async k=>{
  if(k.startsWith("ls/")){const v=localStorage.getItem(k.slice(3));return v==null?undefined:JSON.parse(v)}
  return clone((await loadAll()).get(k))});
// Déconnexion, suppression du compte : on efface aussi ce qui reste sur le téléphone (prénom, téléphone, allergies, adresse,
// clé IA perso, accords…). On ne garde que les réglages de l'appareil : thème, langue, invitation du site, tutoriel vu (2e jugement du 23/12/2026).
const MJ_GARDE=/^(theme|lang|gate\.|tuto|mesure\.off$|td\.deja$|appli\.installee$)/;
// vide le téléphone : recettes, photos, vignettes et stockage local (sauf réglages de l'appareil ; garderSession garde la connexion)
const mjVider=async garderSession=>{try{window.mjMinuteur&&window.mjMinuteur.annuler()}catch{}await tx("docs","readwrite",s=>s.clear());await tx("blobs","readwrite",s=>s.clear());try{await caches.delete("mijonote-vignettes")}catch{}try{window.mjVignettesEffacer&&window.mjVignettesEffacer()}catch{}try{for(const k of LSYNC)localStorage.removeItem(k);for(const k of Object.keys(localStorage))if(!MJ_GARDE.test(k)&&!(garderSession&&/^(td\.auth|acct\.)/.test(k)))localStorage.removeItem(k)}catch{}try{window.mjPartagesEffacer&&await window.mjPartagesEffacer()}catch{}try{localStorage.removeItem("acct.mijonote.lecture")}catch{}};
window.AcctAutreCompte=()=>mjVider(true);
window.MJ.manage=()=>!!(window.Account&&window.Account.manage&&window.Account.manage({signOut:()=>window.MJ.signOut(),deleteAccount:()=>{const b=document.querySelector('[data-acc="delacc"]');if(b)b.click()}}));
window.MJ.account=()=>window.Account&&window.Account.user?window.Account.user.email:null;
window.MJ.signOut=async prevenu=>{const A=window.Account;if(!A)return;
  // depuis « Gérer mon compte », la question n'a pas encore été posée : on prévient si des goûts ou allergies vont être effacés
  if(prevenu!==true){let g={};try{g=JSON.parse(localStorage.getItem("gouts")||"{}")||{}}catch{}
    if((g.regime||(g.allergies||[]).length||g.pasAime)&&!confirm(iaL("Te déconnecter ? Ton régime, tes allergies et « Je n'aime pas » sont gardés seulement sur ce téléphone : ils seront effacés.","Sign out? Your diet, allergies and “I don't like” are kept only on this phone: they will be erased.")))return}
  // des changements pas encore partis (réseau coupé) seraient perdus : on essaie de les envoyer, sinon on prévient
  try{await A.flush()}catch{}
  // les photos ajoutées hors ligne ne sont pas dans la file : on envoie celles qui manquent en ligne (3e jugement, tour 3)
  let photos=0;try{const local=await tx("blobs","readonly",s=>s.getAllKeys());if(local.length){const online=new Set(await A.listBlobs());
    for(const id of local)if(!online.has(id)){const b=await tx("blobs","readonly",s=>s.get(id));if(b)try{await A.putBlob(id,b)}catch{photos++}}}}catch{photos++}
  if((A.pending().length||photos)&&!confirm(iaL("Certains changements ne sont pas encore enregistrés en ligne (pas de réseau ?). Si tu te déconnectes maintenant, ils seront perdus. Te déconnecter quand même ?","Some changes aren't saved online yet (no network?). If you sign out now, they will be lost. Sign out anyway?")))return;
  return A.signOut(()=>mjVider(false))};
window.MJ.deleteAccount=()=>window.Account&&window.Account.deleteAccount(()=>mjVider(false));

/* ---------- downloads ---------- */
const downloads=Object.freeze({save:async({filename,data})=>{
  const blob=data instanceof Blob?data:new Blob([data]);
  const file=new File([blob],filename,{type:blob.type||"application/octet-stream"});
  if(navigator.canShare&&navigator.canShare({files:[file]})&&(window.MJ_NATIVE||/iPhone|iPad|Android/i.test(navigator.userAgent))){
    try{await navigator.share({files:[file],title:filename});return}catch(e){if(e&&e.name==="AbortError"){const x=new Error("Annulé");x.code="declined";throw x}}
  }
  const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=filename;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},4000);
}});

/* ---------- IA : Claude avec la clé de la personne ---------- */
const MODELS={quick:"claude-haiku-5-5",default:"claude-sonnet-5-5",complex:"claude-opus-5-5"};
const err=(code,text)=>{const e=new Error(text||code);e.code=code;if(text)e.mjText=text;return e};

/* ---------- accord avant l'IA (App Store 5.1.2(i), RGPD) ----------
   Rien ne part vers un service d'IA tant que la personne n'a pas dit oui sur cet appareil. Le oui se retire dans Mon compte.
   Les travaux de fond (images des étapes) ne demandent jamais : ils attendent le oui donné pendant une action de la personne. */
// 18/12/2026 : clé « mj_ia_ok2 » = l'accord est redemandé une fois. Depuis le 16/12, la lecture des recettes passe par
// Claude (Anthropic) et plus par Gemini par défaut : l'ancien accord parlait de Gemini seulement.
const IA_OK="mj_ia_ok2";
const iaEN=()=>{try{const v=localStorage.getItem("lang");return v==null?/^en/i.test(navigator.language||""):JSON.parse(v)==="en"}catch{return false}};
const iaL=(fr,en)=>iaEN()?en:fr;
const iaYes=()=>{try{return !!localStorage.getItem(IA_OK)}catch{return false}};
const iaSet=v=>{try{v?localStorage.setItem(IA_OK,JSON.stringify(new Date().toISOString())):localStorage.removeItem(IA_OK)}catch{}document.dispatchEvent(new Event("mj-ia"))};
const HORS_LIGNE=()=>iaL("Pas de connexion. Vérifie ton Wi-Fi ou tes données, puis réessaie.","No connection. Check your Wi-Fi or mobile data, then try again.");
const IA_NO=()=>iaL("Sans ton accord, Mijonote n'utilise pas l'IA. Tu peux l'activer dans Mon compte › Intelligence artificielle.","Without your consent, Mijonote doesn't use AI. You can turn it on in My account › Artificial intelligence.");
let iaAsking=null,iaNoUntil=0;
function iaAsk(){
  if(iaYes())return Promise.resolve(true);
  // « Pas maintenant » vient d'être touché : les demandes qui suivent dans la même action ne redemandent pas
  if(Date.now()<iaNoUntil)return Promise.resolve(false);
  if(iaAsking)return iaAsking;
  iaAsking=new Promise(res=>{
    const w=document.createElement("div");
    w.setAttribute("role","dialog");w.setAttribute("aria-modal","true");w.setAttribute("aria-labelledby","mjIaT");
    w.style.cssText="position:fixed;inset:0;z-index:99999;background:rgba(58,36,24,.45);display:flex;align-items:flex-end;justify-content:center;padding:12px;font-family:Figtree,-apple-system,system-ui,sans-serif";
    const li="margin:0 0 4px";
    w.innerHTML=`<div style="background:var(--surface,#fffdfa);color:var(--ink,#3a2a20);border-radius:18px;max-width:440px;width:100%;max-height:92vh;overflow:auto;padding:22px 20px calc(18px + env(safe-area-inset-bottom,0px));box-shadow:0 20px 60px rgba(58,36,24,.3)">
      <h3 id="mjIaT" style="margin:0 0 10px;font:400 1.375rem 'Young Serif',Georgia,serif">${iaL("Mijonote utilise l'IA","Mijonote uses AI")}</h3>
      <p style="margin:0 0 10px;line-height:1.45;font-size:1rem">${iaL("Pour lire tes recettes (photos, vidéos, liens, messages vocaux), te proposer des idées et illustrer les étapes, Mijonote envoie ces contenus à des services d'intelligence artificielle :","To read your recipes (photos, videos, links, voice messages), suggest ideas and illustrate the steps, Mijonote sends this content to artificial intelligence services:")}</p>
      <ul style="margin:0 0 10px;padding-left:1.2rem;line-height:1.4;font-size:.875rem">
        <li style="${li}"><b>Anthropic Claude</b>${iaL(", pour lire tes recettes et répondre à tes demandes ;",", to read your recipes and answer your requests;")}</li>
        <li style="${li}"><b>Google Gemini</b>${iaL(", pour les messages vocaux, les recherches sur le web, « Créer une image » (les photos que tu choisis et ta phrase) et en secours si Claude ne répond pas ;",", for voice messages, web searches, “Create an image” (the photos you pick and your sentence) and as a backup if Claude doesn't answer;")}</li>
        <li style="${li}"><b>Cloudflare</b>${iaL(", pour les images des étapes, à partir du texte de la recette seulement.",", for the step pictures, from the recipe text only.")}</li>
      </ul>
      <p style="margin:0 0 10px;line-height:1.45;font-size:.875rem;color:var(--muted,#776252)">${iaL("Ton e-mail et ton nom ne sont jamais envoyés. Anthropic et Google ne s'en servent pas pour entraîner leurs modèles. Tu peux retirer ton accord à tout moment dans Mon compte.","Your email and name are never sent. Anthropic and Google don't use this content to train their models. You can withdraw your consent at any time in My account.")}
        <a href="${iaL("confidentialite","privacy")}.html" target="_blank" rel="noopener" style="color:var(--tomato,#a63d27)">${iaL("En savoir plus","Learn more")}</a></p>
      <div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin:14px 0 0;position:sticky;bottom:calc(-18px - env(safe-area-inset-bottom,0px));padding:10px 0 calc(18px + env(safe-area-inset-bottom,0px));margin-bottom:calc(-18px - env(safe-area-inset-bottom,0px));background:var(--surface,#fffdfa)">
        <button data-c style="min-height:48px;padding:.7rem 1.1rem;border-radius:999px;border:1px solid var(--line,#e6d3bd);background:transparent;color:var(--ink,#3a2a20);font:inherit;font-weight:600;font-size:1rem;cursor:pointer">${iaL("Pas maintenant","Not now")}</button>
        <button data-o style="min-height:48px;padding:.7rem 1.3rem;border-radius:999px;border:0;background:#c4492f;color:#fff;font:inherit;font-weight:600;font-size:1rem;cursor:pointer">${iaL("J'accepte","I agree")}</button>
      </div></div>`;
    document.body.appendChild(w);
    const yes=w.querySelector("[data-o]");setTimeout(()=>{yes.focus({preventScroll:true});w.firstElementChild.scrollTop=0},50);
    const done=v=>{w.remove();if(v)iaSet(true);else iaNoUntil=Date.now()+1500;res(v)};
    w.querySelector("[data-c]").onclick=()=>done(false);
    yes.onclick=()=>done(true);
    w.addEventListener("keydown",e=>{if(e.key==="Escape"){e.stopPropagation();done(false)}});
  }).finally(()=>{iaAsking=null});
  return iaAsking;
}
// avant chaque demande à l'IA : bg = travail de fond (jamais de fenêtre, il attend le oui)
async function iaGate(bg){if(iaYes())return;if(bg||!(await iaAsk()))throw err("ai_refused",IA_NO())}
window.MJ.ia={ok:iaYes,ask:iaAsk,gate:iaGate,set:iaSet};
function askKey(){
  return new Promise(res=>{
    const w=document.createElement("div");
    w.style.cssText="position:fixed;inset:0;z-index:99999;background:rgba(20,12,8,.55);display:flex;align-items:center;justify-content:center;padding:16px;font-family:Figtree,-apple-system,sans-serif";
    w.innerHTML=`<div style="background:var(--surface,#fffaf3);color:var(--ink,#2b1d14);border-radius:18px;max-width:420px;width:100%;padding:22px;box-shadow:0 20px 60px rgba(0,0,0,.3)">
      <h3 style="margin:0 0 8px;font:600 1.125rem 'Young Serif',Georgia,serif">Activer la lecture des recettes</h3>
      <p style="margin:0 0 12px;line-height:1.45;font-size:.875rem">Pour lire tes photos et créer les recettes, Mijonote utilise Claude avec ta propre clé Anthropic. Elle reste sur ce téléphone. Compte quelques centimes par lecture.</p>
      <p style="margin:0 0 12px;font-size:.875rem"><a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener" style="color:#b8402c">Créer une clé sur console.anthropic.com</a></p>
      <input type="password" autocomplete="off" placeholder="sk-ant-..." style="width:100%;box-sizing:border-box;padding:.7rem;border:1px solid #d9c6b0;border-radius:12px;font-size:1rem;background:#fff">
      <p data-e style="color:#b8402c;font-size:.8125rem;min-height:1em;margin:6px 0 0"></p>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px">
        <button data-c style="padding:.6rem 1rem;border-radius:999px;border:1px solid #d9c6b0;background:transparent;color:inherit;font-size:1rem">Annuler</button>
        <button data-o style="padding:.6rem 1.1rem;border-radius:999px;border:0;background:#b8402c;color:#fff;font-weight:600;font-size:1rem">Enregistrer</button>
      </div></div>`;
    document.body.appendChild(w);
    const inp=w.querySelector("input");setTimeout(()=>inp.focus(),50);
    const done=v=>{w.remove();res(v)};
    w.querySelector("[data-c]").onclick=()=>done(false);
    w.querySelector("[data-o]").onclick=()=>{const k=inp.value.trim();if(!/^sk-/.test(k)){w.querySelector("[data-e]").textContent="La clé commence par « sk- ».";return}window.MJ.setKey(k);done(true)};
  });
}
async function imgPart(blob){
  let type=blob.type||"image/jpeg";
  const ok=/^image\/(jpeg|png|webp|gif)$/.test(type);
  let out=blob;
  if(!ok||blob.size>3.5e6){
    try{
      const bmp=await createImageBitmap(blob,{imageOrientation:"from-image"});
      const s=Math.min(1,2400/Math.max(bmp.width,bmp.height));
      const c=document.createElement("canvas");c.width=Math.round(bmp.width*s);c.height=Math.round(bmp.height*s);
      c.getContext("2d").drawImage(bmp,0,0,c.width,c.height);bmp.close&&bmp.close();
      out=await new Promise(r=>c.toBlob(r,"image/jpeg",.86));type="image/jpeg";
    }catch{if(!ok)throw err("image_rejected")}
  }
  const b64=await new Promise((ok2,ko)=>{const r=new FileReader();r.onload=()=>ok2(String(r.result).split(",")[1]);r.onerror=()=>ko(r.error);r.readAsDataURL(out)});
  return {type:"image",source:{type:"base64",media_type:type,data:b64}};
}
/* Sans clé sur le téléphone : la lecture passe par la fonction « ia » partagée (Supabase), qui garde les clés côté serveur :
   Claude (Anthropic) d'abord, Gemini (Google) pour le web et en secours (depuis le 16/12/2026). Rien à payer ni à saisir pour la personne. */
const IA={url:"https://vvxkkqcmjrwytagbxdfg.supabase.co/functions/v1/ia",key:"sb_publishable_A-kJQIoJXxdXmjHF8iM40g_RP6myhMo"};
// la session du compte part avec chaque demande : la fonction compte alors les lectures par compte, et pourra refuser
// les appels sans compte (sécurité, 23/12/2026 : avant, n'importe qui pouvait l'appeler en imitant l'adresse du site)
async function authHdr(){try{const A=window.Account;const r=A&&A.sb?await A.sb.auth.getSession():null;const t=r&&r.data&&r.data.session&&r.data.session.access_token;return t?{authorization:"Bearer "+t}:{}}catch{return {}}}
async function jpeg64(blob,max=1568,q=.82){
  // toujours réduite (comme Good Food) : un envoi trop lourd fait tomber le serveur avant qu'il ne réponde
  let out;
  try{const bmp=await createImageBitmap(blob,{imageOrientation:"from-image"});const s=Math.min(1,max/Math.max(bmp.width,bmp.height));
    const c=document.createElement("canvas");c.width=Math.round(bmp.width*s);c.height=Math.round(bmp.height*s);c.getContext("2d").drawImage(bmp,0,0,c.width,c.height);bmp.close&&bmp.close();
    out=await new Promise(r=>c.toBlob(r,"image/jpeg",q))}catch{throw err("image_rejected")}
  return await new Promise((ok,ko)=>{const r=new FileReader();r.onload=()=>ok(String(r.result).split(",")[1]);r.onerror=()=>ko(r.error);r.readAsDataURL(out)});
}
// rapide:true = petit travail de fond où la vitesse compte (descriptions des photos d'étapes) : la fonction commence par son modèle
// le plus rapide et ne laisse aucun essai attendre longtemps. Une ancienne version de la fonction ignore ce champ.
// photo:true = photo d'une recette à lire : la fonction la confie au modèle qui lit le mieux l'écriture à la main (dans la limite du jour)
// lecture:true = recette lue dans un texte ou une légende (sans image) : réglage plus rapide, mesuré aussi fidèle (02/01/2027)
// vite:true (avec lecture) = texte en français : sans réflexion, 5 s (lectureVite dans src/mijonote.html)
async function callServer(input,o){
  const prompt=typeof input==="string"?input:input.map(m=>(m.role==="assistant"?"Ta réponse précédente : ":"")+m.content).join("\n\n");
  if(prompt.length>30000)throw err("prompt_too_large");
  const send=async(max,q)=>{const images=[];for(const b of (o.images||[]).slice(0,6))images.push(await jpeg64(b,max,q));
    const auth=await authHdr();o.onStep&&o.onStep("envoye");
    return fetch(IA.url,{method:"POST",signal:o.signal,headers:{"content-type":"application/json",apikey:IA.key,...auth},body:JSON.stringify({prompt,images,web:o.web===true,...(o.rapide?{rapide:true}:{}),...(o.photo&&images.length?{photo:true}:{}),...(o.lecture&&!images.length?{lecture:true,...(o.vite?{vite:true}:{})}:{})})})};
  let r;
  // o.onStep : dit à l'appli où on en est (préparation des images, puis attente de la réponse)
  if(o.onStep&&(o.images||[]).length)o.onStep("prep");
  try{r=await send(1568,.82)}
  catch(e){if(o.signal&&o.signal.aborted)throw err("cancelled");
    // une photo illisible le restera : on le dit tel quel, sans parler du serveur
    if(e&&e.code==="image_rejected")throw e;
    // deuxième essai avec des images plus légères
    try{r=await send(1024,.75)}catch(e2){if(o.signal&&o.signal.aborted)throw err("cancelled");if(e2&&e2.code==="image_rejected")throw e2;throw err("network",navigator.onLine===false||!(o.images||[]).length?HORS_LIGNE():iaL("Le serveur de lecture n'a pas répondu. Réessaie avec moins d'images, ou dans un instant.","The reading server did not answer. Try with fewer images, or in a moment."))}}
  const out=await r.json().catch(()=>({}));
  if(!r.ok){const st=out.status||r.status;if(st===429)throw err("rate_limited");if(r.status===400)throw err("prompt_too_large");throw err("api_error","La lecture n'a pas marché. Réessaie dans un instant.")}
  const text=String(out.text||"");o.onText&&o.onText({text,delta:text});
  // le serveur dit si la réponse a été coupée faute de place (24/12/2026 : avant, on l'oubliait et l'erreur parlait de photos floues)
  return {text,truncated:out.truncated===true,modelApplied:"serveur"};
}
async function call(input,o={}){
  await iaGate(!!o.serveur);
  // serveur:true = travail de fond (ex. préparer les images des étapes) : jamais facturé sur la clé de la personne
  // web:true = lire une page internet (recherche web du serveur) : seule la fonction du serveur sait le faire
  if(!getKey()||o.serveur||o.web===true)return callServer(input,o);
  const msgs=typeof input==="string"?[{role:"user",content:input}]:input.map(m=>({role:m.role,content:m.content}));
  const imgs=o.images||[];
  if(imgs.length){o.onStep&&o.onStep("prep");const last=msgs[msgs.length-1];const parts=[];for(const b of imgs)parts.push(await imgPart(b));last.content=[...parts,{type:"text",text:String(last.content)}]}
  const model=o.model||MODELS[o.modelTier]||MODELS.default;
  let r;
  o.onStep&&o.onStep("envoye");
  try{
    r=await fetch("https://api.anthropic.com/v1/messages",{method:"POST",signal:o.signal,
      headers:{"content-type":"application/json","x-api-key":getKey(),"anthropic-version":"2023-06-01","anthropic-dangerous-direct-browser-access":"true"},
      body:JSON.stringify({model,max_tokens:16000,stream:true,messages:msgs})});
  }catch(e){if(o.signal&&o.signal.aborted)throw err("cancelled");throw err("network",HORS_LIGNE())}
  if(!r.ok){
    let msg="";try{msg=(await r.json())?.error?.message||""}catch{}
    if(r.status===401){window.MJ.setKey("");throw err("not_granted","Ta clé Claude n'est pas valide. Remets-en une dans Mon compte.")}
    if(r.status===429||r.status===529)throw err("rate_limited");
    if(r.status===413||/too long|too large|maximum/i.test(msg))throw err("prompt_too_large");
    if(/image/i.test(msg))throw err("image_rejected");
    if(/credit|billing/i.test(msg))throw err("billing","Ton compte Anthropic n'a plus de crédit. Recharge-le sur console.anthropic.com.");
    throw err("api_error","Claude a répondu une erreur ("+r.status+"). Réessaie dans un instant.");
  }
  const rd=r.body.getReader(),dec=new TextDecoder();let buf="",text="",stop="";
  try{
    for(;;){const {value,done}=await rd.read();if(done)break;buf+=dec.decode(value,{stream:true});
      let i;while((i=buf.indexOf("\n"))>=0){const line=buf.slice(0,i).trim();buf=buf.slice(i+1);if(!line.startsWith("data:"))continue;
        let ev;try{ev=JSON.parse(line.slice(5))}catch{continue}
        if(ev.type==="content_block_delta"&&ev.delta?.type==="text_delta"){text+=ev.delta.text;o.onText&&o.onText({text,delta:ev.delta.text})}
        else if(ev.type==="message_delta"&&ev.delta?.stop_reason)stop=ev.delta.stop_reason;
        else if(ev.type==="error"){const t=ev.error?.type;if(t==="overloaded_error"||t==="rate_limit_error")throw err("rate_limited");throw err("api_error","Claude a eu un souci. Réessaie.")}
      }}
  }catch(e){if(o.signal&&o.signal.aborted)throw err("cancelled");throw e.code?e:err("network","La connexion a été coupée. Réessaie.")}
  return {text,truncated:stop==="max_tokens",modelApplied:model};
}
function parseJSON(t){
  t=String(t||"").trim().replace(/^```(?:json)?\s*/i,"").replace(/```\s*$/,"");
  try{return JSON.parse(t)}catch{}
  const s=t.search(/[\[{]/);if(s<0)throw err("invalid_json");
  const open=t[s],close=open==="{"?"}":"]",e=t.lastIndexOf(close);
  try{return JSON.parse(t.slice(s,e+1))}catch{}
  // la lecture gratuite ajoute parfois une accolade en trop à la fin : on garde la première valeur JSON complète du texte
  let d=0,q=false,esc=false;
  for(let i=s;i<t.length;i++){
    const c=t[i];
    if(q){if(esc)esc=false;else if(c==="\\")esc=true;else if(c==='"')q=false;continue}
    if(c==='"')q=true;
    else if(c==="{"||c==="[")d++;
    else if((c==="}"||c==="]")&&--d===0){try{return JSON.parse(t.slice(s,i+1))}catch{break}}
  }
  throw err("invalid_json");
}
/* ---------- images des étapes : demandées à la fonction « image » du serveur de Mijonote (Supabase), qui garde le jeton
   du service d'images. Offre gratuite uniquement : un nombre limité d'images par jour, puis « quota » jusqu'au lendemain. ---------- */
const IMG_URL="https://vvxkkqcmjrwytagbxdfg.supabase.co/functions/v1/image";
async function image(prompt,o={}){
  // les images des étapes se font en fond (on ne demande rien) ; « Créer une image » est un geste de la personne : on lui demande son accord
  await iaGate(!o.photo);
  let r;
  try{const h=await authHdr();r=await fetch(IMG_URL,{method:"POST",signal:o.signal,headers:{"content-type":"application/json",apikey:IA.key,...h},
    body:JSON.stringify({prompt:String(prompt||"").slice(0,1500),...(Number.isInteger(o.seed)?{seed:o.seed}:{}),
      // « Créer une image » (onglet Livre) : l'image composée par l'IA à partir des photos de la personne (refs = data:image/…)
      ...(o.photo?{mode:"photo",refs:(o.refs||[]).slice(0,3),format:o.format||"4:3"}:{})})})}
  catch(e){if(o.signal&&o.signal.aborted)throw err("cancelled");throw err("network")}
  if(r.ok&&/^image\//.test(r.headers.get("content-type")||"")){
    let b;
    // la connexion peut tomber pendant que l'image arrive : même erreur que si la demande n'était pas partie
    try{b=await r.blob()}catch(e){throw err(o.signal&&o.signal.aborted?"cancelled":"network")}
    if(b.size>500)return b;throw err("api_error");
  }
  const out=await r.json().catch(()=>({}));
  if(o.signal&&o.signal.aborted)throw err("cancelled");
  // quota = plus d'images aujourd'hui · off = service pas branché · busy = réessayer plus tard · refused = cette image-là est refusée
  // slow = le service d'images n'a pas répondu dans les temps (cette demande-là est à refaire, le reste marche)
  const c=typeof out.code==="string"?out.code:"";
  throw err(["quota","off","busy","refused","slow"].includes(c)?c:r.status===404||r.status===401||r.status===403?"off":r.status===429||r.status>=500?"busy":"api_error");
}
const JSON_NOTE="\n\nRéponds uniquement avec le JSON demandé, sans texte autour ni balises de code.";
const sample=Object.freeze(Object.assign((i,o)=>call(i,o),{
  json:async(i,o)=>{const inp=typeof i==="string"?i+JSON_NOTE:i.map((m,k)=>k===i.length-1?{...m,content:m.content+JSON_NOTE}:m);const res=await call(inp,o);
    try{return parseJSON(res.text)}catch(e){if(res.truncated&&e&&e.code==="invalid_json")throw err("truncated");throw e}},
  limits:async()=>({images:{maxCount:4}}),
  image
}));

/* ---------- window.claude ---------- */
const caps={db,assets,downloads,sample};
window.claude=Object.freeze({use:name=>Promise.resolve(caps[name]||null)});

/* ---------- appli installable ---------- */
// (pas dans l'appli iPhone / Android : native.js y sert les photos lui-même)
if("serviceWorker" in navigator&&!window.MJ_NATIVE){
  const had=!!navigator.serviceWorker.controller;
  navigator.serviceWorker.register("sw.js").catch(()=>{});
  // la première fois, les photos ne s'affichent qu'une fois le service worker aux commandes
  // On ne recharge que s'il y a des photos du carnet sur l'appareil : sinon (première visite, carnet vide) le rechargement doublait le temps d'ouverture (note Google, 23/12/2026).
  navigator.serviceWorker.addEventListener("controllerchange",()=>{if(had||sessionStorage.getItem("mj_sw"))return;
    idb.then(d=>new Promise(ok=>{const q=d.transaction("blobs").objectStore("blobs").count();q.onsuccess=()=>ok(q.result>0);q.onerror=()=>ok(true)})).catch(()=>true)
      .then(photos=>{if(!photos)return;sessionStorage.setItem("mj_sw","1");location.reload()});});
}
try{navigator.storage&&navigator.storage.persist&&navigator.storage.persist()}catch{}
})();
