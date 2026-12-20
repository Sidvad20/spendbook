const V='spendbook-v16';
// Everything the app needs to open and read statements with no signal.
// The PDF and Excel readers load only on first import, so fetch them up front.
const SHELL=['./','index.html','logic.js','manifest.webmanifest','icon-192.png','icon-512.png','apple-touch-icon.png',
  'fonts/anek-latin.woff2','fonts/anek-rupee.woff2','fonts/kalam-400.woff2','fonts/kalam-700.woff2','fonts/kalam-rupee.woff2','lib/pdf.min.js','lib/pdf.worker.min.js','lib/xlsx.full.min.js'];
self.addEventListener('install',e=>e.waitUntil(caches.open(V).then(c=>c.addAll(SHELL.map(u=>new Request(u,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==V).map(k=>caches.delete(k)))).then(()=>clients.claim())));
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET'||u.origin!==location.origin)return;
  e.respondWith(fetch(e.request).then(r=>{if(r.ok){const c=r.clone();caches.open(V).then(x=>x.put(e.request,c))}return r}).catch(()=>caches.match(e.request,{ignoreSearch:true}).then(m=>m||caches.match('index.html'))));
});
