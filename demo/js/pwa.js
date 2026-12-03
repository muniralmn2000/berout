/* تنزيل المنظومة كتطبيق على الموبايل (PWA): أيقونة على الشاشة الرئيسية وتفتح بشاشة كاملة
   - تطبيق الموظف (emp.html) • تطبيق المريض (patient.html) • المنظومة كاملة لحسابات الأقسام
   - أندرويد: زر «نزّل التطبيق» (يحتاج الرابط الآمن https وشهادة المستشفى مثبتة)
   - آيفون: مشاركة ← «إضافة إلى الشاشة الرئيسية» */
(function () {
  'use strict';
  if (window.PWA) return;
  const page = location.pathname.split('/').pop() || 'index.html';
  const kind = /^doc\.html$/.test(page) ? 'doc' : /^(emp|checkin)\.html$/.test(page) ? 'emp' : (/^patient\.html$/.test(page) || /[?&]p=1/.test(location.search)) ? 'patient' : 'app';
  const NAME = { emp: 'تطبيق الموظف', doc: 'تطبيق الطبيب', patient: 'مستشفى بيروت', app: 'مستشفى بيروت' }[kind];
  const head = document.head || document.documentElement;
  const add = (tag, attrs) => { const el = document.createElement(tag); Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v)); head.appendChild(el); return el; };
  if (!document.querySelector('link[rel=manifest]')) add('link', { rel: 'manifest', href: '/' + kind + '.webmanifest' });
  if (!document.querySelector('meta[name=theme-color]')) add('meta', { name: 'theme-color', content: '#0a1f44' });
  if (!document.querySelector('link[rel=apple-touch-icon]')) { add('link', { rel: 'apple-touch-icon', href: '/img/apple-touch-icon.png' });
  add('meta', { name: 'apple-mobile-web-app-capable', content: 'yes' }); add('meta', { name: 'mobile-web-app-capable', content: 'yes' });
  add('meta', { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' }); add('meta', { name: 'apple-mobile-web-app-title', content: NAME }); }
  if ('serviceWorker' in navigator && window.isSecureContext) addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));

  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const mobile = () => matchMedia('(max-width: 820px)').matches || /android|iphone|ipad|ipod/i.test(navigator.userAgent);
  let ev = null;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); ev = e; chip(); });
  addEventListener('appinstalled', () => { const c = document.getElementById('pwaChip'); if (c) c.remove(); ev = null; });

  const css = `.pwa-chip{position:fixed;z-index:9999;bottom:calc(84px + env(safe-area-inset-bottom));left:14px;display:flex;align-items:center;gap:8px;background:#0a1f44;color:#fff;border:0;border-radius:999px;padding:10px 16px 10px 12px;font:700 14px 'IBM Plex Sans Arabic',Tahoma,sans-serif;box-shadow:0 10px 28px rgba(10,31,68,.35);cursor:pointer}
  .pwa-chip img{width:26px;height:26px;border-radius:8px}.pwa-chip .x{margin-inline-start:4px;opacity:.7;font-weight:400;padding:0 4px}
  .pwa-ov{position:fixed;inset:0;z-index:10000;background:rgba(5,15,36,.6);display:flex;align-items:flex-end;justify-content:center}
  .pwa-sh{background:#fff;color:#0a1f44;width:100%;max-width:480px;border-radius:24px 24px 0 0;padding:20px 18px calc(20px + env(safe-area-inset-bottom));font-family:'IBM Plex Sans Arabic',Tahoma,sans-serif;direction:rtl;max-height:88vh;overflow:auto}
  .pwa-sh h3{display:flex;align-items:center;gap:10px;font-size:18px;margin:0 0 12px}.pwa-sh h3 img{width:44px;height:44px;border-radius:12px}
  .pwa-sh ol{margin:0;padding-inline-start:20px;line-height:2.1;font-size:15px}.pwa-sh b{color:#1d5fb4}.pwa-sh .w{background:#fff7e6;color:#7a4a00;border-radius:12px;padding:10px 12px;font-size:13.5px;line-height:1.8;margin-top:10px}
  .pwa-sh button,.pwa-sh a.bt{display:flex;align-items:center;justify-content:center;margin-top:14px;width:100%;height:50px;border:0;border-radius:14px;background:#0a1f44;color:#fff;font:700 15px inherit;font-family:inherit;text-decoration:none;cursor:pointer}.pwa-sh .sec{background:#eaf2fc;color:#1d5fb4}`;
  function style() { if (document.getElementById('pwaCss')) return; const s = document.createElement('style'); s.id = 'pwaCss'; s.textContent = css; document.head.appendChild(s); }
  function chip() {
    if (standalone() || !mobile() || document.getElementById('pwaChip') || page === 'app.html') return; // صفحة التنزيل فيها زرها
    try { if (sessionStorage.getItem('pwa.hide')) return; } catch (e) {}
    if (!document.body) return addEventListener('DOMContentLoaded', chip);
    style(); const b = document.createElement('button'); b.id = 'pwaChip'; b.className = 'pwa-chip'; b.type = 'button';
    b.innerHTML = '<img src="/img/' + (kind === 'emp' ? 'icon-emp-192' : 'icon-192') + '.png" alt="">نزّل التطبيق<span class="x" title="إخفاء">✕</span>';
    b.onclick = e => { if (e.target.classList.contains('x')) { b.remove(); try { sessionStorage.setItem('pwa.hide', '1'); } catch (er) {} return; } install(); };
    document.body.appendChild(b);
  }
  function sheet(html) {
    style(); const o = document.createElement('div'); o.className = 'pwa-ov'; o.innerHTML = '<div class="pwa-sh">' + html + '<button class="sec" data-pwax>تمام</button></div>';
    o.onclick = e => { if (e.target === o || e.target.closest('[data-pwax]')) o.remove(); }; document.body.appendChild(o);
  }
  const httpsUrl = async () => { try { const j = await (await fetch('/api/pub/app')).json(); if (j.base) return j.base + location.pathname + location.search; } catch (e) {} return 'https://' + location.hostname + ':8443' + location.pathname + location.search; };
  async function install() {
    if (standalone()) return sheet('<h3>✓ التطبيق منزّل</h3><p>انت فاتحه من التطبيق توّا.</p>');
    if (ev) { ev.prompt(); try { const r = await ev.userChoice; if (r && r.outcome === 'accepted') { const c = document.getElementById('pwaChip'); if (c) c.remove(); } } catch (e) {} ev = null; return; }
    const top = '<h3><img src="/img/' + (kind === 'emp' ? 'icon-emp-192' : 'icon-192') + '.png" alt="">نزّل «' + NAME + '» على موبايلك</h3>';
    if (ios) return sheet(top + '<ol><li>افتح الرابط هذا في <b>Safari</b> (مش في متصفح ثاني)</li><li>اضغط زر <b>المشاركة</b> ⬆️ تحت</li><li>انزل واختار <b>«إضافة إلى الشاشة الرئيسية»</b></li><li>اضغط <b>«إضافة»</b> — الأيقونة تطلع مع تطبيقاتك</li></ol>' + (!window.isSecureContext ? '<div class="w">للبصمة والموقع والكاميرا: ركّب شهادة المستشفى مرة وحدة، وافتح الرابط الآمن قبل ما تضيفه.</div><a class="bt" href="/cert.html">ركّب شهادة المستشفى</a>' : ''));
    if (!window.isSecureContext) return sheet(top + '<ol><li>ركّب <b>شهادة المستشفى</b> مرة وحدة (من الزر تحت)</li><li>افتح <b>الرابط الآمن</b> (https)</li><li>من قائمة المتصفح ⋮ اختار <b>«تثبيت التطبيق»</b> أو <b>«إضافة إلى الشاشة الرئيسية»</b></li></ol><a class="bt" href="/cert.html">١) ركّب شهادة المستشفى</a><a class="bt sec" href="' + (await httpsUrl()) + '">٢) افتح الرابط الآمن</a>');
    return sheet(top + '<ol><li>افتح قائمة المتصفح <b>⋮</b> (فوق على اليمين أو اليسار)</li><li>اختار <b>«تثبيت التطبيق»</b> أو <b>«إضافة إلى الشاشة الرئيسية»</b></li><li>اضغط <b>«تثبيت»</b> — الأيقونة تطلع مع تطبيقاتك</li></ol>');
  }
  /* إشعارات الموبايل: لازم ضغطة من المستخدم — وفي الآيفون لازم التطبيق يكون منزّل على الشاشة الرئيسية */
  const pushOk = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && window.isSecureContext;
  const u8 = s => { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)); return Uint8Array.from(b, c => c.charCodeAt(0)); };
  async function pushState() { if (!pushOk()) return 'unsupported'; if (Notification.permission === 'denied') return 'denied'; try { const reg = await navigator.serviceWorker.getRegistration(); const s = reg && await reg.pushManager.getSubscription(); return s && Notification.permission === 'granted' ? 'on' : 'off'; } catch (e) { return 'off'; } }
  async function pushEnable() {
    if (!pushOk()) { if (ios && !standalone()) return { error: 'في الآيفون: نزّل التطبيق على الشاشة الرئيسية الأول، وافتحه من الأيقونة، وبعدها فعّل الإشعارات' }; return { error: window.isSecureContext ? 'المتصفح هذا ما يدعمش الإشعارات' : 'الإشعارات تحتاج الرابط الآمن (https)' }; }
    const perm = await Notification.requestPermission(); if (perm !== 'granted') return { error: 'ما سمحتش بالإشعارات — تقدر تسمح بيها من إعدادات الموبايل' };
    const reg = await navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready);
    const k = await (await fetch('/api/push/key')).json(); let s = await reg.pushManager.getSubscription();
    if (!s) s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: u8(k.key) });
    const r = await fetch('/api/push/sub', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sub: s.toJSON() }) }); if (!r.ok) return { error: 'ما قدرناش نسجلوا الموبايل' };
    await fetch('/api/push/test', { method: 'POST' }); return { ok: true };
  }
  async function pushOff() { try { const reg = await navigator.serviceWorker.getRegistration(), s = reg && await reg.pushManager.getSubscription(); if (s) { await fetch('/api/push/unsub', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: s.endpoint }) }); await s.unsubscribe(); } } catch (e) {} return { ok: true }; }
  window.PWA = { install, standalone, kind, push: { state: pushState, enable: pushEnable, off: pushOff, ok: pushOk } };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', chip); else chip();
  if (ios) setTimeout(chip, 400);
})();
