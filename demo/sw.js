/* عامل التطبيق (Service Worker): باش المنظومة تتنزل كتطبيق على الموبايل وتفتح بسرعة
   - الصفحات: من السيرفر ديما (البيانات حية) — ولو الشبكة طايحة تطلع صفحة «ما فيش اتصال»
   - الملفات الثابتة (التصميم، الأيقونات، الخطوط): تتحفظ على الجهاز وتتحدث في الخلفية
   - البيانات (/api) وملف data.js (فيه بيانات حسب الحساب): ما تتحفظش أبداً */
const V = 'bh-v1', CORE = ['/offline.html', '/img/icon-192.png', '/img/logo-full.jpg', '/css/hosp.css'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(CORE)).catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(K => Promise.all(K.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET') return;
  const u = new URL(r.url), same = u.origin === self.location.origin;
  if (same && (/^\/(api|v|iclock)\//.test(u.pathname) || /\.crt$/.test(u.pathname) || u.pathname === '/js/data.js' || u.pathname === '/sw.js')) return;
  if (r.mode === 'navigate') { e.respondWith(fetch(r).catch(() => caches.match('/offline.html'))); return; }
  const isStatic = same ? /\.(css|js|png|jpg|jpeg|svg|ico|woff2?|webmanifest|mp3)$/.test(u.pathname) : /(unpkg\.com|fonts\.googleapis\.com|fonts\.gstatic\.com|cdnjs\.cloudflare\.com)$/.test(u.hostname);
  if (!isStatic) return;
  e.respondWith(caches.open(V).then(async c => { const hit = await c.match(r); const net = fetch(r).then(res => { if (res && (res.ok || res.type === 'opaque')) c.put(r, res.clone()); return res; }).catch(() => hit); return hit || net; }));
});
