// Offline-Cache für die Stempeluhr. Bei Änderungen die Versionsnummer erhöhen.
const C='stempeluhr-v46';
const FILES=['./','./index.html','./manifest.json','./apple-touch-icon.png','./icon-192.png','./icon-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(FILES.map(f=>new Request(f,{cache:'reload'})))));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k)))));self.clients.claim()});
self.addEventListener('fetch',e=>{
  // Server-Anfragen (Login, Sync) nie zwischenspeichern
  if(e.request.method!=='GET'||new URL(e.request.url).origin!==location.origin||new URL(e.request.url).pathname.includes('/test/'))return;
  // Immer frisch vom Server (GitHub hält Dateien sonst bis zu 10 Min. im Zwischenspeicher), offline aus dem Cache
  e.respondWith(fetch(e.request,{cache:'no-cache'}).then(r=>{const cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp));return r}).catch(()=>caches.match(e.request).then(r=>r||caches.match('./index.html'))));
});
self.addEventListener('push',e=>{let d={};try{d=e.data.json()}catch(x){d={title:'Stempeluhr',body:e.data&&e.data.text()}}
  e.waitUntil(self.registration.showNotification(d.title||'Stempeluhr',{body:d.body||'',icon:'icon-192.png',badge:'icon-192.png',tag:d.tag,data:{url:d.url||'./'}}))});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(ws=>{const w=ws.find(x=>x.url.includes(self.registration.scope));return w?w.focus():clients.openWindow(e.notification.data.url)}))});
