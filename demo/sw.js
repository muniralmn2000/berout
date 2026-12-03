/* عامل التطبيق (Service Worker): باش المنظومة تتنزل كتطبيق على الموبايل وتفتح بسرعة
   - الصفحات: من السيرفر ديما (البيانات حية) — ولو الشبكة طايحة تطلع صفحة «ما فيش اتصال»
   - الملفات الثابتة (التصميم، الأيقونات، الخطوط): تتحفظ على الجهاز وتتحدث في الخلفية
   - البيانات (/api) وملف data.js (فيه بيانات حسب الحساب): ما تتحفظش أبداً */
const V = 'bh-v3', CORE = ['/offline.html', '/img/icon-192.png', '/img/logo-full.jpg', '/css/hosp.css'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(CORE)).catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(K => Promise.all(K.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
/* الإشعار وصل (حتى والتطبيق مسكّر) */
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (er) { d = { title: 'مستشفى بيروت', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'مستشفى بيروت', { body: d.body || '', icon: d.icon || '/img/icon-192.png', badge: '/img/icon-192.png', tag: d.tag || undefined, data: { url: d.url || '/' }, dir: 'rtl', lang: 'ar', renotify: !!d.tag }));
});
/* الضغط على الإشعار يفتح التطبيق على الصفحة المناسبة */
self.addEventListener('notificationclick', e => {
  e.notification.close(); const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(L => { const w = L.find(c => c.url.split('#')[0] === url.split('#')[0]) || L[0]; if (w) { return w.navigate ? w.navigate(url).then(x => (x || w).focus()).catch(() => w.focus()) : w.focus(); } return self.clients.openWindow(url); }));
});
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET') return;
  const u = new URL(r.url), same = u.origin === self.location.origin;
  if (same && (/^\/(api|v|iclock)\//.test(u.pathname) || /\.crt$/.test(u.pathname) || u.pathname === '/js/data.js' || u.pathname === '/sw.js')) return;
  // فتح الصفحات: نخلّوه للمتصفح مباشرة — الآيفون يرفض أي تحويل (redirect) يجي من العامل ويطلّع صفحة بيضة
  // (مثلاً emp.html ← صفحة الدخول لما التطبيق المنزّل يفتح أول مرة)
  if (r.mode === 'navigate') return;
  const isStatic = same ? /\.(css|js|png|jpg|jpeg|svg|ico|woff2?|webmanifest|mp3)$/.test(u.pathname) : /(unpkg\.com|fonts\.googleapis\.com|fonts\.gstatic\.com|cdnjs\.cloudflare\.com)$/.test(u.hostname);
  if (!isStatic) return;
  // ملفات المنظومة نفسها: من السيرفر الأول (باش أي تحديث يوصل على طول) والنسخة المحفوظة لو ما فيش شبكة
  // الخطوط والمكتبات من برا: من النسخة المحفوظة (ما تتغيرش) وتتحدث في الخلفية
  e.respondWith(caches.open(V).then(async c => { const save = res => { if (res && (res.ok || res.type === 'opaque')) c.put(r, res.clone()); return res; };
    if (same) return fetch(r).then(save).catch(() => c.match(r));
    const hit = await c.match(r), net = fetch(r).then(save).catch(() => hit); return hit || net; }));
});
