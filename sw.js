// Offline-Cache für die Stempeluhr. Bei Änderungen die Versionsnummer erhöhen.
const C='stempeluhr-v63';
const FILES=['./','./index.html','./manifest.json','./apple-touch-icon.png','./icon-192.png','./icon-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(FILES.map(f=>new Request(f,{cache:'reload'})))));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k)))));self.clients.claim()});
self.addEventListener('fetch',e=>{const q=e.request,u=new URL(q.url);
  // Server-Anfragen (Login, Sync) nie zwischenspeichern
  if(q.method!=='GET'||u.origin!==location.origin||u.pathname.includes('/test/'))return;
  // Immer frisch vom Server (GitHub hält Dateien sonst bis zu 10 Min. im Zwischenspeicher).
  // Braucht er länger als 2,5 s, meldet einen Fehler oder ist offline, kommt die gespeicherte Version – die neue wird für den nächsten Start geladen.
  const net=fetch(q,{cache:'no-cache'}),old=()=>caches.match(q).then(r=>r||(q.mode==='navigate'?caches.match('./index.html'):undefined));
  e.waitUntil(net.then(r=>{if(!r.ok)return;const cp=r.clone();return caches.open(C).then(c=>c.put(q,cp))}).catch(()=>{}));
  e.respondWith(new Promise((ok,no)=>{const t=setTimeout(()=>old().then(r=>r&&ok(r)),2500);
    net.then(async r=>{clearTimeout(t);ok(r.status>=400?await old()||r:r)},async x=>{clearTimeout(t);const r=await old();r?ok(r):no(x)})}));
});
self.addEventListener('push',e=>{let d={};try{d=e.data.json()}catch(x){d={title:'Stempeluhr',body:e.data&&e.data.text()}}
  e.waitUntil(self.registration.showNotification(d.title||'Stempeluhr',{body:d.body||'',icon:'icon-192.png',badge:'icon-192.png',tag:d.tag,data:{url:d.url||'./'}}))});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(ws=>{const w=ws.find(x=>x.url.includes(self.registration.scope));return w?w.focus():clients.openWindow(e.notification.data.url)}))});
