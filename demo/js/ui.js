/* منظومة المستشفى — أدوات الواجهة المشتركة (نفس أدوات منظومة البحرين)
   1) تحميل الأيقونات الخطية (Lucide)
   2) الشريط الجانبي الموحد لصفحات الإدارة
   3) تبديل أي إيموجي في الواجهة بأيقونة خطية نظيفة (تلقائي) */
(function () {
  'use strict';
  const LUCIDE = 'https://unpkg.com/lucide@0.460.0/dist/umd/lucide.min.js';
  const waiters = [];
  function withLucide(cb) {
    if (window.lucide) return cb();
    waiters.push(cb);
    if (!document.querySelector('script[data-lucide-loader]')) {
      const s = document.createElement('script'); s.src = LUCIDE; s.dataset.lucideLoader = '1';
      s.onload = () => waiters.splice(0).forEach(f => f());
      document.head.appendChild(s);
    }
  }
  const icons = () => withLucide(() => lucide.createIcons());

  /* الشريط الجانبي */
  const NAV = [
    ['الإدارة العامة', [['org.html', 'network', 'الهيكل التنظيمي'], ['monitor.html', 'gauge', 'لوحة المراقبة'], ['report-day.html', 'file-text', 'التقرير اليومي'], ['director.html', 'crown', 'مكتب المدير العام'], ['director.html?t=sec', 'mail', 'السكرتارية — الصادر والوارد'], ['director.html?t=media', 'megaphone', 'قسم الإعلام'], ['ops.html', 'layout-dashboard', 'مركز القيادة'], ['reports.html', 'file-chart-column', 'التقارير والإحصائيات']]],
    ['1. الشؤون الإدارية', [['hr.html', 'users', 'شؤون العاملين'], ['staff.html', 'contact-round', 'سجل الموظفين والأطباء'], ['attendance.html', 'scan-line', 'الحضور والبصمة'], ['presence.html', 'map-pin-check', 'الحضور بالموقع'], ['reception.html', 'concierge-bell', 'الاستقبال'], ['security.html', 'shield', 'الأمن'], ['security.html?t=vis', 'id-card', 'مكتب الزوار'], ['support.html', 'monitor-cog', 'تقنية المعلومات'], ['support.html?t=maint', 'wrench', 'الصيانة'], ['users.html', 'key-round', 'المستخدمين والصلاحيات']]],
    ['2. الإدارة المالية', [['finance.html', 'vault', 'الخزينة الرئيسية'], ['finance.html?t=acc', 'calculator', 'قسم الحسابات'], ['finance.html?t=je', 'book-open', 'القيود اليومية'], ['insurance.html', 'building-2', 'فواتير الشركات'], ['finance.html?t=bank', 'landmark', 'المصارف والفروقات'], ['billing.html', 'receipt-text', 'فواتير المرضى'], ['payroll.html', 'wallet', 'الرواتب'], ['accounting.html', 'chart-line', 'قائمة الدخل']]],
    ['3. الإدارة الطبية', [['medaff.html', 'clipboard-check', 'الشؤون الطبية والإشراف'], ['stores.html', 'warehouse', 'المشتريات ومخازن الأدوية'], ['stock.html', 'package-search', 'جرد وأصناف الأدوية'], ['surgery.html', 'scissors', 'العمليات'], ['nursing.html', 'heart-handshake', 'الإشراف التمريضي'], ['archive.html', 'archive', 'الأرشيف الطبي'], ['contracts.html', 'file-signature', 'المتعاقدين'], ['wards.html', 'bed-double', 'الإيواء'], ['housekeeping.html', 'shield-plus', 'التعقيم'], ['icu.html', 'heart-pulse', 'العناية الفائقة'], ['infection.html', 'bug', 'مكافحة العدوى'], ['lab.html', 'flask-conical', 'المختبرات الطبية'], ['pacs.html', 'scan', 'الأشعة'], ['clinic.html', 'stethoscope', 'العيادات الخارجية'], ['pharmacy.html', 'pill', 'الصيدلية'], ['dispatch.html', 'ambulance', 'النقل والإسعاف'], ['er.html', 'siren', 'الطوارئ']]],
    ['خدمات المرضى الذكية', [['patients.html', 'contact', 'سجل المرضى'], ['records.html', 'folder-heart', 'الملف الطبي الموحد'], ['certs.html', 'file-badge', 'التقارير الطبية والإجازات'], ['followup.html', 'bot', 'المتابعة الذكية AI'], ['telemed.html', 'video', 'الاستشارات أونلاين'], ['messages.html', 'send', 'الواتساب والتذكيرات'], ['access.html', 'accessibility', 'التسهيلات والمرافقين'], ['network.html', 'share-2', 'شبكة الإحالات'], ['ask.html', 'sparkles', 'اسأل المنظومة']]],
    ['خدمات طبية إضافية', [['chronic.html', 'heart-pulse', 'الأمراض المزمنة'], ['medrec.html', 'clipboard-check', 'سجل إعطاء الأدوية'], ['vaccines.html', 'syringe', 'التطعيمات'], ['education.html', 'graduation-cap', 'التثقيف وورش العمل'], ['physio.html', 'activity', 'العلاج الطبيعي'], ['bloodbank.html', 'droplet', 'بنك الدم'], ['dialysis.html', 'activity', 'غسيل الكلى'], ['checkups.html', 'clipboard-check', 'باقات الفحص'], ['homecare.html', 'house-plus', 'الرعاية المنزلية'], ['doctors.html', 'calendar-days', 'الأطباء والجداول']]],
    ['الجودة والخدمات المساندة', [['quality.html', 'award', 'الجودة والاعتماد'], ['docs.html', 'file-check', 'المستندات الصادرة والتحقق'], ['complaints.html', 'inbox', 'الشكاوي ورضا المرضى'], ['expiry.html', 'calendar-x', 'مراقبة الصلاحية'], ['devices.html', 'cpu', 'الأجهزة الطبية'], ['kitchen.html', 'utensils', 'تغذية المرضى'], ['whatsapp.html', 'message-circle', 'مساعد الواتساب']]],
    ['', [['index.html', 'grid-2x2', 'كل التطبيقات']]],
  ];
  const BUILT = new Set(NAV.flatMap(g => g[1].map(x => x[0])));
  const ARCHES = '<svg viewBox="0 0 100 100" fill="none"><path d="M38 6H84a8 8 0 0 1 8 8V86a8 8 0 0 1-8 8H38A24 24 0 0 1 38 46A20 20 0 0 1 38 6Z" fill="#fff"/><text x="63" y="77" text-anchor="middle" font-family="Great Vibes,cursive" font-size="80" fill="#14306e">B</text></svg>';
  /* ===== الصلاحيات: كل حساب يشوف شاشات قسمه بس ===== */
  const TABBED = { 'finance.html': 'tr', 'director.html': 'dash', 'security.html': 'sec', 'support.html': 'it', 'lab.html': 'lab', 'medrec.html': 'rec' };
  function can(href) {
    const M = window.ME; if (!M) return true;
    if (M.admin) return true;
    if (href === 'users.html') return false; // إدارة المستخدمين للحساب الأعلى بس
    if ((M.pages || []).includes('*')) return true;
    let [f, q] = String(href).split('?'); f = f.replace(/^\//, '');
    let t = q && new URLSearchParams(q).get('t'); if (!t && TABBED[f]) t = TABBED[f];
    return M.pages.some(p => { let [pf, pq] = p.split('?'); let pt = pq && new URLSearchParams(pq).get('t'); if (!pt && TABBED[pf]) pt = TABBED[pf]; return pf === f && (!pt || pt === t); });
  }
  // إخفاء التبويبات اللي ما تخصش الحساب، وتحويله لتبويبه لو فتح تبويب مش من صلاحيته
  function guardTabs() {
    const M = window.ME; if (!M || M.admin) return;
    const f = location.pathname.split('/').pop() || 'index.html', btns = [...document.querySelectorAll('#tab [data-t]')]; if (!btns.length) return;
    const ok = btns.filter(b => can(f + '?t=' + b.dataset.t));
    btns.forEach(b => { if (!ok.includes(b)) b.style.display = 'none'; });
    const cur = new URLSearchParams(location.search).get('t') || TABBED[f] || btns[0].dataset.t;
    if (ok.length && !can(f + '?t=' + cur)) location.replace(f + '?t=' + ok[0].dataset.t);
  }
  async function logout() { try { await fetch('/api/logout', { method: 'POST' }); } catch (e) {} location.replace('/login.html'); }
  function sidebar(el, badges = {}) {
    const here = (location.pathname.split('/').pop() || 'index.html') + location.search, M = window.ME;
    const nav = NAV.map(([t, items]) => [t, items.filter(([h]) => can(h))]).filter(([, items]) => items.length);
    if (M && M.admin) nav.push(['إدارة المنظومة', [['accounts.html', 'key-round', 'الحسابات والصلاحيات'], ['integrations.html', 'plug', 'الربط: واتساب والبصمة'], ['cameras.html', 'cctv', 'الكاميرات والمناطق'], ['testing.html', 'flask-conical', '🧪 لوحة التجارب'], ['backup.html', 'hard-drive', 'النسخ الاحتياطي'], ['catalog.html', 'list-checks', 'القوائم الأساسية (الأسعار والتأمين)'], ['golive.html', 'rocket', 'الجاهزية والتشغيل الفعلي']]]);
    const home = M && !M.admin && !(M.pages || []).includes('*') ? M.home : 'index.html';
    el.innerHTML = `<a class="logo" href="${home}"><span class="lm">${ARCHES}</span><div><b class="lgB">Beirut</b><b class="lgH">Hospital</b><small>${HOSP.name} • #صحتكم_تهمنا</small></div></a>` +
      nav.map(([t, items]) => (t ? `<div class="nav-t">${t}</div>` : '<div style="flex:1"></div>') + items.map(([href, ic, l]) =>
        `<a class="nav ${href === here || (href === here.split('?')[0] && !NAV.some(g => g[1].some(x => x[0] === here))) ? 'on' : ''}" href="${href}"><i data-lucide="${ic}"></i>${l}${badges[href] ? `<em>${badges[href]}</em>` : ''}</a>`).join('')).join('') +
      (M ? `<div class="me-box"><span class="me-av">${esc((M.name || '?').replace(/^(قسم|مكتب|موظفو|موظفة|موظف|إدارة|وحدة) /, '').trim().replace(/^ال/, '')[0] || '?')}</span><div class="me-t"><b>${esc(M.name)}</b><small>${esc(M.grp || '')}</small></div>${!M.patient_mrn && M.username !== 'screens' ? '<button class="me-b" data-mepush title="إشعارات الموبايل على الجهاز هذا"><i data-lucide="bell"></i></button>' : ''}${!M.staff_id && !M.patient_mrn && M.username !== 'screens' ? '<button class="me-b dm-b" data-dm title="المراسلات الداخلية بين الأقسام"><i data-lucide="messages-square"></i><em class="dm-n"></em></button>' : ''}<a class="me-b" href="account.html" title="حسابي وكلمة المرور"><i data-lucide="key-round"></i></a><button class="me-b" data-logout title="تسجيل خروج"><i data-lucide="log-out"></i></button></div>` : '');
    const lo = el.querySelector('[data-logout]'); if (lo) lo.onclick = logout;
    const dmb = el.querySelector('[data-dm]'); if (dmb && window.DM) { dmb.onclick = () => DM.open(); DM.start(); }
    const pb = el.querySelector('[data-mepush]'); if (pb) { pb.onclick = async () => { if (!window.PWA || !PWA.push) return toast('افتح المنظومة من الرابط الآمن (https) باش الإشعارات تخدم'); const st = await PWA.push.state(); if (st === 'on') { await fetch('/api/push/test', { method: 'POST' }); return toast('الإشعارات مفعّلة — انبعت إشعار تجربة'); } const r = await PWA.push.enable(); toast(r.error ? '⚠ ' + r.error : '✓ الإشعارات اتفعّلت على الجهاز هذا'); };
      setTimeout(async () => { if (window.PWA && PWA.push && await PWA.push.state() === 'on') pb.style.color = '#4ade80'; }, 1200); }
    if (!document.getElementById('me-css')) { const s = document.createElement('style'); s.id = 'me-css'; s.textContent = '.me-box{display:flex;align-items:center;gap:10px;margin:14px 6px 6px;padding:10px 12px;border-radius:14px;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.1)}.me-av{width:34px;height:34px;border-radius:10px;background:#2a6fc4;color:#fff;display:grid;place-items:center;font-weight:700;flex-shrink:0}.me-t{min-width:0;flex:1}.me-t b{display:block;font-size:12.5px;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.me-t small{display:block;font-size:11px;color:#9fb8da;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.me-b{width:32px;height:32px;border-radius:9px;display:grid;place-items:center;color:#cfe0f7;background:rgba(255,255,255,.08);border:0;cursor:pointer;flex-shrink:0}.me-b:hover{background:rgba(255,255,255,.18)}.me-b svg{width:16px;height:16px}.dm-b{position:relative}.dm-n{position:absolute;top:-5px;left:-5px;background:#e5484d;color:#fff;font-style:normal;font-size:10px;font-weight:700;border-radius:99px;padding:0 5px;min-width:16px;line-height:16px;display:none}.dm-n.on{display:block}'; document.head.appendChild(s); }
    icons(); guardTabs();
    document.dispatchEvent(new Event('ui:sidebar'));
  }


  /* تبديل الإيموجي بأيقونات */
  const MAP = {
    '✅': 'circle-check', '🎁': 'gift', '⚠': 'triangle-alert', '☕': 'coffee', '🧒': 'baby', '⭐': 'star', '🍽': 'utensils', '🪑': 'armchair', '🚗': 'car', '💬': 'message-circle',
    '🚶': 'footprints', '🏨': 'hotel', '🛍': 'shopping-bag', '🏋': 'dumbbell', '🛎': 'concierge-bell', '🧹': 'sparkles', '🔑': 'key-round', '🧭': 'navigation', '💼': 'briefcase', '🚻': 'bath',
    '📍': 'map-pin', '🏬': 'store', '🔧': 'wrench', '👔': 'shirt', '🚪': 'door-open', '📷': 'camera', '🆘': 'life-buoy', '🗝': 'key', '👑': 'crown', '⏰': 'alarm-clock', '💡': 'lightbulb',
    '👤': 'user', '💳': 'credit-card', '🔕': 'bell-off', '🧺': 'shopping-basket', '📞': 'phone', '🛏': 'bed-double', '☀': 'sun', '🛋': 'sofa', '🧸': 'toy-brick', '👨‍🍳': 'chef-hat',
    '💧': 'droplet', '🌅': 'sunrise', '📋': 'clipboard-list', '👗': 'shirt', '📱': 'smartphone', '🏷': 'tag', '🌙': 'moon', '🎉': 'party-popper', '🚨': 'siren', '🧽': 'sparkles',
    '🎡': 'ferris-wheel', '🌇': 'sunset', '🔌': 'plug', '🗺': 'map', '🌸': 'flower-2', '🛡': 'shield', '🏃': 'footprints', '🕒': 'clock', '🧪': 'flask-conical', '📶': 'wifi', '🍰': 'cake-slice',
    '🧾': 'receipt', '💍': 'gem', '👟': 'footprints', '💊': 'pill', '💄': 'sparkle', '🚕': 'car-taxi-front', '🧴': 'droplets', '📺': 'tv', '🏊': 'waves', '🆕': 'circle-dot', '🔔': 'bell',
    '👮': 'shield', '👀': 'eye', '📣': 'megaphone', '✋': 'hand', '📖': 'book-open', '🛒': 'shopping-cart', '💻': 'laptop', '🍳': 'chef-hat', '👆': 'pointer', '🚀': 'send', '🚽': 'bath',
    '🌿': 'leaf', '🏙': 'building', '🏠': 'house', '✨': 'sparkles', '🔍': 'search', '🥿': 'footprints', '🌱': 'sprout', '❄': 'snowflake', '🔒': 'lock', '🛁': 'bath', '🔇': 'bell-off',
    '🎛': 'sliders-horizontal', '🔨': 'hammer', '⏱': 'timer', '🚙': 'car', '🕯': 'flame', '💎': 'gem', '📎': 'paperclip', '📤': 'share-2', '🖐': 'fingerprint', '⬇': 'arrow-down',
    '🔄': 'rotate-cw', '💑': 'heart', '👨‍👩‍👧': 'users', '🧊': 'snowflake', '🧻': 'scroll', '🧼': 'droplets', '👃': 'wind', '🗑': 'trash-2', '🍢': 'beef', '🍔': 'sandwich', '🍕': 'pizza',
    '🥗': 'salad', '🍝': 'soup', '🥤': 'cup-soda', '🫖': 'coffee', '🥐': 'croissant', '🧋': 'cup-soda', '🍯': 'cookie', '🪥': 'sparkle', '🚿': 'shower-head', '🎬': 'clapperboard',
    '🪟': 'blinds', '🍫': 'candy', '🍾': 'wine', '⛔': 'ban', '💰': 'banknote', '📝': 'file-pen-line', '🎒': 'backpack', '🤼': 'swords', '🔥': 'flame', '👛': 'wallet', '🚑': 'ambulance', '🩺': 'stethoscope', '💉': 'syringe', '🩸': 'droplet', '🏥': 'hospital', '🩻': 'scan', '🫀': 'heart-pulse', '🧬': 'dna', '♿': 'accessibility', '🌡': 'thermometer', '🤒': 'thermometer', '🦴': 'bone',
    '📌': 'pin', '🧥': 'shirt', '🎧': 'headphones', '⌚': 'watch', '📿': 'gem', '🧩': 'puzzle', '👜': 'shopping-bag', '🕶': 'glasses', '💅': 'sparkle', '🖼': 'image', '🎂': 'cake',
    '🎟': 'ticket', '👥': 'users', '🏢': 'building-2', '📊': 'chart-column', '⚡': 'zap', '🏪': 'store', '🎯': 'target', '📅': 'calendar', '🔗': 'link', '🧠': 'brain', '📈': 'trending-up',
    '👋': '', '🤍': '', '💚': '', '🙏': '', '😊': '', '😅': '', '🙂': '', '🇱🇾': '', '👨': '', '👩': '',
  };
  const DOTS = { '🟢': '#10b981', '🔴': '#ef4444', '🟠': '#f59e0b', '🔵': '#3b82f6', '⚪': '#cbd5e1', '●': null };
  const keys = Object.keys(MAP).concat(Object.keys(DOTS).filter(k => DOTS[k])).sort((a, b) => b.length - a.length);
  const RE = new RegExp('(' + keys.map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\uFE0F?\\s?', 'gu');
  const SKIP = 'script,style,textarea,input,select,option,canvas,svg,[data-noicon]';
  let pending = false;
  function swap() {
    pending = false;
    if (!document.body) return;
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, { acceptNode: n => { RE.lastIndex = 0; return RE.test(n.nodeValue) && !(n.parentElement && n.parentElement.closest(SKIP)) ? 1 : 2; } });
    const nodes = []; while (w.nextNode()) nodes.push(w.currentNode);
    let added = false;
    for (const n of nodes) {
      const s = n.nodeValue, f = document.createDocumentFragment(); let last = 0, m;
      RE.lastIndex = 0;
      while ((m = RE.exec(s))) {
        if (m.index > last) f.append(s.slice(last, m.index));
        const k = m[1], sp = m[0].endsWith(' ') ? ' ' : '';
        if (DOTS[k]) { const d = document.createElement('span'); d.className = 'ei-dot'; d.style.background = DOTS[k]; f.append(d, sp || ' '); }
        else if (MAP[k]) { const i = document.createElement('i'); i.dataset.lucide = MAP[k]; i.className = 'ei'; f.append(i, sp); added = true; }
        last = m.index + m[0].length;
      }
      f.append(s.slice(last)); n.replaceWith(f);
    }
    document.querySelectorAll('option').forEach(o => { RE.lastIndex = 0; if (RE.test(o.textContent)) { RE.lastIndex = 0; o.textContent = o.textContent.replace(RE, '').trim(); } });
    if (added || document.querySelector('i[data-lucide]')) icons();
  }
  const schedule = () => { if (!pending) { pending = true; requestAnimationFrame(swap); } };
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  document.addEventListener('DOMContentLoaded', schedule);

  /* أدوات صغيرة مشتركة للصفحات الجديدة */
  const kpis = (el, list) => { el.innerHTML = list.map(([ic, t, l, v, s]) => '<div class="kpi"><div class="t">' + l + '<i class="' + t + '"><i data-lucide="' + ic + '"></i></i></div><b>' + v + '</b><div class="s">' + s + '</div></div>').join(''); icons(); };
  let tt;
  function toast(m) {
    let t = document.getElementById('toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; t.id = 'toast'; document.body.append(t); }
    t.innerHTML = '<i data-lucide="circle-check"></i>' + m; icons(); t.classList.add('show');
    clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), 2800);
  }
  function modal(ic, tc, title, sub, body, foot) {
    let m = document.getElementById('modal');
    if (!m) {
      m = document.createElement('div'); m.className = 'modal'; m.id = 'modal'; m.innerHTML = '<div class="modal-box" id="mbox"></div>'; document.body.append(m);
      m.addEventListener('click', e => { if (e.target === m || e.target.closest('[data-x]')) m.classList.remove('open'); });
    }
    m.querySelector('#mbox').innerHTML = '<div class="modal-h"><span class="ico ' + tc + '"><i data-lucide="' + ic + '"></i></span><div><h3>' + title + '</h3><p>' + sub + '</p></div><button class="btn icon" data-x><i data-lucide="x"></i></button></div><div class="modal-b">' + body + '</div><div class="modal-f">' + (foot || '') + '<button class="btn" data-x>إغلاق</button></div>';
    m.classList.add('open'); icons();
  }
  // خانات إجبارية في النوافذ: ما ينحفظ شي لين تتعبّى (بدل ما ينحفظ اسم فاضي أو تجريبي)
  document.addEventListener('click', e => {
    const b = e.target.closest('.modal-f .btn:not([data-x])'); if (!b) return;
    const box = b.closest('.modal-box'), miss = box && [...box.querySelectorAll('[data-must]')].filter(i => !String(i.value || '').trim());
    if (miss && miss.length) { e.preventDefault(); e.stopImmediatePropagation(); miss.forEach(i => { i.style.borderColor = '#d92d20'; i.oninput = () => { i.style.borderColor = ''; }; }); miss[0].focus(); toast('⚠ عبّي الخانات المطلوبة: ' + miss.map(i => ((i.closest('.field') || {}).querySelector ? (i.closest('.field').querySelector('label') || {}).textContent : '') || 'خانة').join('، ')); }
  }, true);
  const close = () => { const m = document.getElementById('modal'); if (m) m.classList.remove('open'); };
  // أول مرة البيانات تتجهز تتحفظ وحدها، باش كل الصفحات (والمساعد الذكي) يشوفوا نفس الأرقام
  // إعدادات الجهاز نفسه (أي سرير هذا التابلت، أي قسم هذي الممرضة) تبقى على الجهاز — والباقي كله في قاعدة البيانات المشتركة
  const LOCAL_KEYS = ['hosp.fee.file', 'hosp.patient.seen', 'hosp.room.bed', 'hosp.room.ctl', 'hosp.nurse.ward', 'hosp.mar.me', 'hosp.nurse.pro', 'hosp.tele.doc', 'hosp.clinic.doc']; // إعدادات الجهاز نفسه (ما تتشاركش بين الأجهزة)
  const shared = k => window.AB && !LOCAL_KEYS.includes(k) && !String(k).startsWith('hosp.dev.');
  // التشغيل الفعلي: القيم الافتراضية التجريبية ما ترجعش — السجلات تبدا فاضية، والمخزون والعدّادات صفر لين يتدخل الجرد الحقيقي
  const zero = v => Array.isArray(v) ? v.map(zero) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([a, b]) => [a, zero(b)])) : typeof v === 'number' ? 0 : v;
  function liveDef(k, v) {
    if (!window.AB || AB.read().seeded !== 'live' || v == null) return v;
    if (/^hosp.(blood.donors|cssd|ins.pa|vax.camp|doc.leave|or..+)$/.test(k)) return Array.isArray(v) ? [] : {};
    if (/^hosp.(jci|blood.inv|stores)$/.test(k)) return zero(v);
    if (k === 'hosp.pharm.stock' && Array.isArray(v)) return v.map(x => Object.assign({}, x, { stock: 0 }));
    return v;
  }
  const load = (k, def) => {
    if (shared(k)) { const v = AB.read()['ls:' + k]; if (v != null) return v; }
    else { try { const v = JSON.parse(localStorage.getItem(k)); if (v != null) return v; } catch (e) {} }
    const v = liveDef(k, typeof def === 'function' ? def() : def); if (v != null && typeof v === 'object') save(k, v); return v;
  };
  const save = (k, v) => { if (shared(k)) return AB.update(d => { d['ls:' + k] = v; }); try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const money = n => Math.round(n).toLocaleString('en-US') + ' د.ل';
  const hm = t => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

  /* أدوات المستشفى المشتركة */
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const TRI = { 1: 'إنعاش فوري', 2: 'طارئ جداً', 3: 'عاجل', 4: 'أقل إلحاحاً', 5: 'غير عاجل' };
  const tri = n => `<span class="tri tri${n}" title="${TRI[n]}">${n}</span>`;
  function vitals(v) {
    if (!v) return '';
    const bad = { hr: v.hr != null && (v.hr > 110 || v.hr < 50), spo2: v.spo2 < 92, bp: +String(v.bp).split('/')[0] > 160, temp: v.temp >= 38.5, rr: v.rr > 24 };
    const z = (x, u) => x == null || x === '' ? '—' : esc(x) + (u || ''); // القياس اللي ما اتقاستش يطلع «—» مش null
    return `<div class="vit"><div class="${bad.hr ? 'bad' : ''}">النبض<b>${z(v.hr)}</b></div><div class="${bad.bp ? 'bad' : ''}">الضغط<b>${z(v.bp)}</b></div><div class="${bad.spo2 && v.spo2 != null ? 'bad' : ''}">الأكسجين<b>${z(v.spo2, '%')}</b></div><div class="${bad.temp ? 'bad' : ''}">الحرارة<b>${z(v.temp, '°')}</b></div></div>`;
  }
  const flagChip = f => f === 'high' ? '<span class="chip red">مرتفع</span>' : f === 'low' ? '<span class="chip blue">منخفض</span>' : f === 'warn' ? '<span class="chip amber">حدّي</span>' : '<span class="chip green">طبيعي</span>';
  const initials = n => String(n || '').replace('د. ', '').split(' ').map(x => x[0]).slice(0, 2).join(' ');
  const AVC = ['t-blue', 't-green', 't-violet', 't-pink', 't-amber', 't-accent'];
  const av = (n, size) => `<span class="av ${AVC[String(n).length % AVC.length]}"${size ? ` style="width:${size}px;height:${size}px"` : ''}>${initials(n)}</span>`;
  /* الملف الطبي المختصر — يفتح من أي شاشة */
  let PF = null;
  function patientFile(mrn, fetched) {
    PF = mrn; if (!fetched && AB.patientHistory) AB.patientHistory(mrn).then(() => { if (PF === mrn && document.querySelector('#modal.open')) patientFile(mrn, true); }).catch(() => {}); // التاريخ القديم كامل من السيرفر
    const d = AB.read(), p = AB.person(d, mrn), I = HD.ins(p.insurer);
    const stays = (d.adm || []).filter(a => a.mrn === mrn).sort((a, b) => b.at - a.at).slice(0, 4);
    const visits = d.bookings.filter(b => b.mrn === mrn).sort((a, b) => b.at - a.at).slice(0, 4);
    const labs = d.orders.filter(o => o.mrn === mrn).sort((a, b) => b.at - a.at).slice(0, 5);
    const rx = d.rx.filter(r => r.mrn === mrn).sort((a, b) => b.at - a.at)[0];
    const bed = Object.entries(d.beds).find(([, b]) => b.mrn === mrn);
    const now = window.INBOX ? INBOX.where(d, mrn) : [];
    const body = (now.length ? `<div style="background:#f3f8ff;border-radius:12px;padding:10px 12px"><div class="mini-t">وين المريض توّا</div><div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">${now.map(([t, c, x]) => `<span class="chip ${c === 'r' ? 'red' : c === 'g' ? 'green' : 'blue'}">${esc(t)}${x ? ' — ' + esc(x) : ''}</span>`).join('')}</div></div>` : '') + `<div style="display:flex;gap:8px;flex-wrap:wrap">${p.blood ? `<span class="chip red">فصيلة ${p.blood}</span>` : ''}<span class="chip">${p.sex || ''} • ${p.age}${p.age !== '' ? ' سنة' : ''}</span><span class="chip blue">${I.name}${I.cover ? ' • ' + I.cover + '%' : ''}</span>${bed ? `<span class="chip violet">منوّم: ${HD.bedLabel(bed[0])}</span>` : ''}</div>
      ${(p.allergies || []).length ? `<div style="background:var(--red-bg);color:var(--red);border-radius:12px;padding:10px 12px;font-weight:600;display:flex;gap:8px;align-items:center"><i data-lucide="triangle-alert"></i>حساسية: ${p.allergies.join('، ')}</div>` : ''}
      ${(p.chronic || []).length ? `<div><div class="mini-t">أمراض مزمنة</div><div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px">${p.chronic.map(c => `<span class="chip amber">${c}</span>`).join('')}</div></div>` : ''}
      <div><div class="mini-t">آخر الزيارات</div>${visits.map(v => `<div style="display:flex;justify-content:space-between;font-size:13px;padding:5px 0;border-bottom:1px solid var(--line)"><span>${HD.doc(v.doctor).name} — ${HD.dept(v.dept).name}${v.dx ? `<small class="muted" style="display:block">${esc(v.dx)}</small>` : ''}</span><span class="muted">${AB.dateLabel(v.at)}</span></div>`).join('') || '<div class="muted" style="font-size:13px">ما فيش</div>'}</div>
      <div><div class="mini-t">التحاليل والأشعة</div>${labs.map(o => { const T = HD.test(o.test); return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:13px;padding:5px 0;border-bottom:1px solid var(--line)"><span>${T.name}${o.result ? `<small class="muted" style="display:block">${esc(o.result.text)}</small>` : ''}</span>${o.result ? flagChip(o.result.flag) : '<span class="chip">قيد التنفيذ</span>'}</div>`; }).join('') || '<div class="muted" style="font-size:13px">ما فيش</div>'}</div>
      ${can('certs.html') ? `<a class="btn sm" href="certs.html?mrn=${encodeURIComponent(mrn)}" style="align-self:flex-start"><i data-lucide="file-badge"></i>تقرير طبي / إجازة مرضية</a>` : ''}
      ${stays.length ? `<div><div class="mini-t">التنويم</div>${stays.map(a => `<div style="display:flex;justify-content:space-between;font-size:13px;padding:5px 0;border-bottom:1px solid var(--line)"><span>${esc(a.no)} — ${esc(a.wardName || a.ward)}${a.dx ? `<small class="muted" style="display:block">${esc(a.dx)}</small>` : ''}</span><span class="muted">${new Date(a.at).toLocaleDateString('en-GB')}${a.out ? ' ← ' + new Date(a.out).toLocaleDateString('en-GB') + ` (${a.days} يوم)` : ' • منوّم توا'}</span></div>`).join('')}</div>` : ''}
      ${rx ? `<div><div class="mini-t">آخر وصفة (${rx.no})</div><div style="font-size:13px">${rx.items.map(i => i.drug + ' — ' + i.dose).join('<br>')}</div></div>` : ''}`;
    modal('folder-heart', 't-accent', p.name, `ملف رقم ${p.mrn}${p.phone ? ' • ' + p.phone : ''}`, body);
    // المستندات الورقية الممسوحة (من الأرشيف)
    if (can('archive.html') || can('records.html')) fetch('/api/scans/list?mrn=' + encodeURIComponent(mrn)).then(r => r.ok ? r.json() : null).then(j => { if (!j || !j.list.length) return; const b = document.querySelector('#mbox .modal-b'); if (!b) return; const el = document.createElement('div'); el.innerHTML = '<div class="mini-t">مستندات ممسوحة من الأرشيف (' + j.list.length + ')</div>' + j.list.map(x => '<a href="/api/scans/file?id=' + x.id + '" target="_blank" style="display:flex;justify-content:space-between;font-size:13px;padding:5px 0;border-bottom:1px solid var(--line);color:inherit"><span>' + esc(x.title) + '</span><small class="muted">' + new Date(x.at).toLocaleDateString('en-GB') + '</small></a>').join(''); b.appendChild(el); }).catch(() => {});
  }
  const clock = el => { clearInterval(el.id ? window['__clk_' + el.id] : 0); const f = () => { el.textContent = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); }; f(); const h = setInterval(f, 10000); if (el.id) window['__clk_' + el.id] = h; };
  function say(text) { try { const u = new SpeechSynthesisUtterance(text); u.lang = 'ar-SA'; u.rate = .9; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch (e) {} }
  function beep(f) { try { const c = new (window.AudioContext || window.webkitAudioContext)(), o = c.createOscillator(), g = c.createGain(); o.frequency.value = f || 880; o.connect(g); g.connect(c.destination); g.gain.setValueAtTime(.15, c.currentTime); g.gain.exponentialRampToValueAtTime(.001, c.currentTime + .5); o.start(); o.stop(c.currentTime + .5); } catch (e) {} }

  /* رسم بياني خطي بسيط (SVG) — للاتجاهات في الملف الطبي والجودة والمساعد */
  function line(vals, o = {}) {
    const w = o.w || 520, h = o.h || 150, p = 26, c = o.color || '#1d5fb4', lo = Math.min(...vals, o.min != null ? o.min : Infinity), hi = Math.max(...vals, o.max != null ? o.max : -Infinity), rg = hi - lo || 1;
    const X = i => p + i * (w - 2 * p) / Math.max(1, vals.length - 1), Y = v => h - p - (v - lo) / rg * (h - 2 * p);
    const pts = vals.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ');
    const band = o.band ? `<rect x="${p}" y="${Y(Math.min(hi, o.band[1]))}" width="${w - 2 * p}" height="${Math.max(0, Y(Math.max(lo, o.band[0])) - Y(Math.min(hi, o.band[1])))}" fill="#10b981" opacity=".08"/>` : '';
    return `<svg viewBox="0 0 ${w} ${h}" style="width:100%;height:auto;display:block">${band}
      ${[0, .5, 1].map(f => `<line x1="${p}" x2="${w - p}" y1="${p + f * (h - 2 * p)}" y2="${p + f * (h - 2 * p)}" stroke="#eef1f5"/>`).join('')}
      <polygon points="${X(0)},${h - p} ${pts} ${X(vals.length - 1)},${h - p}" fill="${c}" opacity=".08"/>
      <polyline points="${pts}" fill="none" stroke="${c}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
      ${vals.map((v, i) => `<circle cx="${X(i)}" cy="${Y(v)}" r="${i === vals.length - 1 ? 4.5 : 3}" fill="#fff" stroke="${c}" stroke-width="2"/>${o.labels ? `<text x="${X(i)}" y="${h - 6}" text-anchor="middle" font-size="11" fill="#94a3b8" font-family="IBM Plex Sans Arabic">${o.labels[i]}</text>` : ''}${o.values !== false ? `<text x="${X(i)}" y="${Y(v) - 9}" text-anchor="middle" font-size="11" font-weight="600" fill="#475569" font-family="IBM Plex Sans Arabic">${v}${o.unit || ''}</text>` : ''}`).join('')}</svg>`;
  }
  /* أعمدة أفقية بسيطة */
  const bars = (list, color) => { const mx = Math.max(...list.map(x => x[1]), 1); return list.map(([n, v, s]) => `<div style="display:grid;grid-template-columns:120px 1fr 70px;gap:10px;align-items:center;font-size:13px;padding:5px 0"><span style="color:var(--text2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${n}</span><div class="bar" style="height:8px"><i style="width:${v / mx * 100}%;background:${color || 'var(--accent)'}"></i></div><b style="font-weight:600;text-align:left">${s != null ? s : v}</b></div>`).join(''); };

  /* كود QR حقيقي: UI.qr('نص', 140) يرجع عنصر يتعبّى وحده (يتمسح بأي كاميرا موبايل) */
  const QRLIB = 'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js';
  let qrWait = null;
  const qrLib = () => window.qrcode ? Promise.resolve() : (qrWait = qrWait || new Promise((res, rej) => { const s = document.createElement('script'); s.src = QRLIB; s.onload = res; s.onerror = rej; document.head.appendChild(s); }));
  const qr = (text, size) => `<span class="qrbox" data-qr="${esc(text)}" style="display:inline-block;width:${size || 140}px;height:${size || 140}px;background:#fff;border-radius:10px;padding:6px"></span>`;
  function fillQR() {
    const L = document.querySelectorAll('[data-qr]:not([data-qrok])'); if (!L.length) return;
    qrLib().then(() => L.forEach(el => { const q = qrcode(0, 'M'); q.addData(unescape(encodeURIComponent(el.dataset.qr))); q.make(); el.innerHTML = q.createSvgTag({ scalable: true, margin: 0 }); const sv = el.querySelector('svg'); if (sv) { sv.style.width = '100%'; sv.style.height = '100%'; } el.dataset.qrok = 1; })).catch(() => {});
  }
  new MutationObserver(() => requestAnimationFrame(fillQR)).observe(document.documentElement, { childList: true, subtree: true });
  /* إشعار "انبعت على الواتساب" بلون الواتساب */
  function waToast(m) { toast('<span style="color:#25d366;display:inline-flex"><svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.3 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.3-.7-2.8-1.1-4.5-4-4.7-4.2-.1-.2-1.1-1.5-1.1-2.8s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .5l-.4.6-.3.4c-.1.1-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.4 2.4 1.5.3.2.5.1.6-.1l.8-1c.2-.3.4-.2.7-.1l1.9.9c.3.1.5.2.5.3.1.2.1.7-.1 1.3z"/></svg></span>' + m); }

  (function(){ const sc = document.createElement('script'); sc.src = 'js/help.js'; document.head.appendChild(sc); const ib = document.createElement('script'); ib.src = 'js/inbox.js'; document.head.appendChild(ib); })();
  /* ===== الطاقم الموجود الآن (من البصمة: التطبيق وأجهزة البصمة والـ QR) — od = d.onDuty ===== */
  const DUTY = { in: ['موجود الآن', '#0e7c4a', '#e7f7ee'], out: ['انصرف', '#465a78', '#eef2f7'], absent: ['غايب اليوم', '#b42318', '#fdecec'], leave: ['إجازة', '#6d28d9', '#f1ecfd'], off: ['راحة اليوم', '#8a9bb5', '#f1f5fa'], none: ['ما سجّلش حضور', '#9a5b00', '#fff4e0'] };
  function duty(od, id) { // id = رقم الموظف (E001) أو رقم الطبيب (D01)
    if (!od || !od.staff) return null;
    if (od.staff[id]) return od.staff[id];
    for (const k in od.staff) if (od.staff[k].doc === id) return od.staff[k];
    return null;
  }
  function dutyChip(od, id, short) {
    const r = duty(od, id); if (!r) return '';
    const D = DUTY[r.st] || DUTY.none;
    return '<span class="duty-chip" style="display:inline-flex;align-items:center;gap:5px;border-radius:99px;padding:2px 9px;font-size:11.5px;font-weight:600;white-space:nowrap;color:' + D[1] + ';background:' + D[2] + '"><i style="width:7px;height:7px;border-radius:50%;background:' + D[1] + '"></i>' + D[0] + (!short && r.st === 'in' && r.in ? ' من ' + hm(r.in) : '') + '</span>';
  }
  // لوحة: o = { roles: ['doctor','nurse'], dept: 'نص من اسم القسم', title, max }
  function dutyPanel(el, od, o) {
    if (!el) return; o = o || {};
    if (!od || !od.staff) { el.innerHTML = '<div class="card-h"><h3><i data-lucide="user-check"></i>' + (o.title || 'الطاقم الموجود الآن') + '</h3></div><div class="card-b" style="color:#8a9bb5;font-size:13px">بيانات الحضور تجهز خلال دقيقة…</div>'; icons(); return; }
    const L = Object.entries(od.staff).map(([id, r]) => Object.assign({ id }, r)).filter(r => (!o.roles || o.roles.includes(r.role)) && (!o.dept || String(r.dept).includes(o.dept)));
    const ord = { in: 0, none: 1, absent: 2, out: 3, leave: 4, off: 5 };
    L.sort((a, b) => (ord[a.st] ?? 9) - (ord[b.st] ?? 9) || String(a.dept).localeCompare(String(b.dept), 'ar'));
    const c = k => L.filter(r => r.st === k).length, RN = { doctor: 'طبيب', nurse: 'تمريض', lab: 'مختبر', pharm: 'صيدلة', er: 'طوارئ', recep: 'استقبال', admin: 'إدارة', cash: 'مالية', support: 'خدمات' };
    const max = o.max || 60;
    el.innerHTML = '<div class="card-h"><h3><i data-lucide="user-check"></i>' + (o.title || 'الطاقم الموجود الآن') + '</h3><span class="end" style="font-size:12.5px;color:#5d7090"><b style="color:#0e7c4a">' + c('in') + '</b> موجود • <b style="color:#9a5b00">' + c('none') + '</b> ما سجّلش • <b style="color:#b42318">' + c('absent') + '</b> غايب • ' + c('out') + ' انصرف</span></div>' +
      '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:8px;padding:12px 16px;max-height:' + (o.height || 320) + 'px;overflow:auto">' +
      L.slice(0, max).map(r => '<div style="display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:12px;background:#f7fafd;opacity:' + (r.st === 'in' ? 1 : .78) + '">' + av(r.name, 34) + '<div style="min-width:0;flex:1"><b style="display:block;font-size:13px;color:#0a1f44;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(r.name) + '</b><small style="display:block;font-size:11.5px;color:#6b7d99;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc((RN[r.role] || '') + ' • ' + String(r.dept).replace('الأطباء — ', '')) + '</small>' + dutyChip(od, r.id) + '</div></div>').join('') +
      (L.length > max ? '<div style="font-size:12px;color:#8a9bb5;align-self:center">+ ' + (L.length - max) + ' آخرين</div>' : '') + '</div>';
    icons();
  }

  /* ===== القوائم الطويلة: 10 في الصفحة + أرقام الصفحات (1 2 3 …) + بحث + من تاريخ / إلى تاريخ =====
     الحديث والمفتوح من الشاشة نفسها (لحظي)، والأقدم من السيرفر بنفس البحث — كل السجلات من سنين توصلها من نفس القائمة
     UI.pager(el, { key, coll, items: d => [...], row: (x, d) => html, wrap: rows => html, size: 10, text: (x, d) => '...', eq: () => ({}), ne: () => ({}), empty, fetch: async p => ({ total, items }) }) */
  const PG = {};
  if (!document.getElementById('pg-css')) { const s = document.createElement('style'); s.id = 'pg-css'; s.textContent = '.pg-bar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:10px 14px;border-bottom:1px solid var(--line,#eef2f7)}.pg-bar .input{height:36px}.pg-bar .q{flex:1;min-width:160px}.pg-bar .dt{width:150px}.pg-bar small{color:var(--text3,#8a9bb5);font-size:12px}.pg-nav{display:flex;gap:6px;flex-wrap:wrap;align-items:center;justify-content:center;padding:12px 14px;border-top:1px solid var(--line,#eef2f7)}.pg-nav button{min-width:36px;height:34px;padding:0 10px;border-radius:10px;border:1px solid var(--line2,#dfe6ef);background:#fff;font:600 13px inherit;font-family:inherit;cursor:pointer;color:var(--text,#0a1f44)}.pg-nav button.on{background:var(--accent,#1d5fb4);border-color:var(--accent,#1d5fb4);color:#fff}.pg-nav button:disabled{opacity:.4;cursor:default}.pg-nav .gap{color:var(--text3,#8a9bb5);padding:0 2px}.pg-nav .info{width:100%;text-align:center;font-size:12px;color:var(--text3,#8a9bb5)}.pg-old{display:inline-block;font-size:11px;font-weight:600;color:#6b7d99;background:#f1f5fa;border-radius:99px;padding:1px 8px;margin-inline-start:6px}'; document.head.appendChild(s); }
  const dayTs = (v, end) => { if (!v) return 0; const x = new Date(v + 'T00:00:00'); if (end) x.setHours(23, 59, 59, 999); return x.getTime(); };
  function pager(host, o) {
    if (!host || !window.AB) return;
    const st = PG[o.key] || (PG[o.key] = { page: 1, q: '', from: '', to: '', res: {}, typing: 0 }), size = o.size || 10, d = AB.read();
    st.host = host; st.o = o;
    if (host._pgKey !== o.key) { host._pgKey = o.key; host.innerHTML = ''; } // الشاشة بدّلت القائمة (تبويب ثاني) ← شريط بحث جديد بقيم القائمة هذي
    if (!host.querySelector(':scope > .pg-bar')) {
      host.innerHTML = `<div class="pg-bar"${o.bar === false ? ' style="display:none"' : ''}><input class="input q" data-pg="q" placeholder="${esc(o.placeholder || 'ابحث بالاسم، رقم الملف، رقم المستند…')}"><small>من</small><input class="input dt" type="date" data-pg="from"><small>إلى</small><input class="input dt" type="date" data-pg="to"><button class="btn sm" data-pg="clr" title="مسح البحث"><i data-lucide="x"></i></button></div><div class="pg-list"></div><div class="pg-nav"></div>`;
      host.querySelector('[data-pg="q"]').value = st.q; host.querySelector('[data-pg="from"]').value = st.from; host.querySelector('[data-pg="to"]').value = st.to;
      // الأحداث تقرا حالة القائمة المعروضة توا (مش اللي كانت وقت إنشاء الشريط)
      const cur = () => PG[host._pgKey];
      host.oninput = e => { const k = e.target.dataset && e.target.dataset.pg, S = cur(); if (!S || !k || !['q', 'from', 'to'].includes(k)) return; S.typing = Date.now(); clearTimeout(host._pgT); host._pgT = setTimeout(() => { S[k] = e.target.value.trim(); S.page = 1; S.res = {}; pager(S.host, S.o); }, k === 'q' ? 300 : 0); };
      host.onclick = e => { const b = e.target.closest('[data-pg]'), S = cur(); if (!S || !b || b.tagName === 'INPUT') return; e.stopPropagation(); const v = b.dataset.pg; if (v === 'clr') { S.q = S.from = S.to = ''; S.page = 1; S.res = {}; host.innerHTML = ''; return pager(S.host, S.o); } S.page = +v; pager(S.host, S.o); host.scrollIntoView({ block: 'nearest' }); };
      if (Date.now() - st.typing < 2000) { const i = host.querySelector('[data-pg="q"]'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); } // الشاشة اتحدثت وانت تكتب
    }
    const q = st.q.toLowerCase(), from = dayTs(st.from), to = dayTs(st.to, true), when = x => (o.date ? o.date(x) : x.at) || 0;
    // أرقام ملفات المرضى اللي اسمهم فيه كلمة البحث (البحث بالاسم يشمل السجلات القديمة في السيرفر)
    const mrns = q && !/^\d+$/.test(q) ? [...new Set([...(HD.PATIENTS || []), ...Object.values(d.guests || {})].filter(p => p && String(p.name || '').toLowerCase().includes(q)).map(p => p.mrn).concat(Object.entries(d.pedit || {}).filter(([, p]) => String(p.name || '').toLowerCase().includes(q)).map(([m]) => m)))].slice(0, 100) : [];
    const hay = x => (o.text ? o.text(x, d) : JSON.stringify(x) + ' ' + (x.mrn ? AB.patName(d, x.mrn) : '')).toLowerCase();
    let local = [];
    if (!o.fetch) {
      local = (o.items(d) || []).filter(x => !o.coll || AB.isHot(x));
      if (q) local = local.filter(x => hay(x).includes(q) || (x.mrn && mrns.includes(x.mrn)));
      if (from) local = local.filter(x => when(x) >= from); if (to) local = local.filter(x => when(x) <= to);
      local.sort((a, b) => when(b) - when(a));
    }
    // الجزء القديم من السيرفر (أو القائمة كاملة لو الشاشة تجيبها بنفسها: سجل العمليات مثلاً)
    const start = (st.page - 1) * size, needOld = o.fetch || o.coll;
    const params = { q: st.q, from: from || '', to: to || '', mrns, eq: o.eq ? o.eq() : null, ne: o.ne ? o.ne() : null };
    const offset = Math.max(0, start - local.length), limit = start + size > local.length ? Math.min(size, start + size - local.length) : 1;
    const rk = JSON.stringify(params) + '|' + offset + '|' + limit, res = st.res[rk];
    if (needOld && !res) {
      st.res[rk] = { loading: true, total: (Object.values(st.res).find(r => r.total != null && r.pk === JSON.stringify(params)) || {}).total };
      const go = o.fetch ? o.fetch(Object.assign({ offset, limit }, params)) : AB.hist(Object.assign({ c: o.coll, offset, limit, scope: 'old' }, params));
      go.then(j => { st.res[rk] = { total: j.total, items: j.items || [], pk: JSON.stringify(params) }; if (st.host && document.body.contains(st.host)) pager(st.host, st.o); })
        .catch(e => { st.res[rk] = { total: 0, items: [], err: e.message }; if (st.host && document.body.contains(st.host)) pager(st.host, st.o); });
    }
    const R = st.res[rk] || {}, oldTotal = needOld ? (R.total != null ? R.total : 0) : 0, total = local.length + oldTotal, pages = Math.max(1, Math.ceil(total / size));
    if (st.page > pages && !R.loading) { st.page = pages; return pager(host, o); }
    const rows = local.slice(start, start + size), oldRows = start + size > local.length && R.items ? R.items.slice(0, size - rows.length) : [];
    const oldIds = new Set(oldRows.map(x => String(x.id))), dd = oldRows.length ? AB.read() : d; // القديم اتبنى في المخزن — نقراه من جديد باش الأزرار تشتغل عليه
    const all = rows.concat(oldRows.map(x => ((dd[o.coll] || []).find(y => String(y.id) === String(x.id))) || x));
    const html = all.map(x => { const h = o.row(x, dd); return oldIds.has(String(x.id)) && o.oldTag !== false ? h.replace(/(<\/b>|<\/td>)/, '<span class="pg-old">أرشيف</span>$1') : h; }).join('');
    const list = host.querySelector(':scope > .pg-list');
    list.innerHTML = all.length ? (o.wrap ? o.wrap(html) : html) : (R.loading ? `<div class="empty" style="padding:24px">جاري البحث في الأرشيف…</div>` : `<div class="empty" style="padding:24px">${esc(R.err || o.empty || (q || from || to ? 'ما فيش نتائج للبحث هذا' : 'ما فيش سجلات'))}</div>`);
    // أرقام الصفحات: ‹ 1 2 3 … 9 ›
    const nums = []; const add = n => nums.push(n);
    if (pages <= 9) for (let i = 1; i <= pages; i++) add(i); else { const lo = Math.max(2, Math.min(st.page - 2, pages - 6)), hi = Math.min(pages - 1, Math.max(st.page + 2, 7)); add(1); if (lo > 2) add('…'); for (let i = lo; i <= hi; i++) add(i); if (hi < pages - 1) add('…'); add(pages); } // 1 2 3 4 5 6 7 … 40
    host.querySelector(':scope > .pg-nav').innerHTML = total <= size && st.page === 1 ? (total ? `<div class="info">${total} سجل</div>` : '') : `<button data-pg="${st.page - 1}" ${st.page <= 1 ? 'disabled' : ''}>‹</button>${nums.map(n => n === '…' ? '<span class="gap">…</span>' : `<button data-pg="${n}" class="${n === st.page ? 'on' : ''}">${n}</button>`).join('')}<button data-pg="${st.page + 1}" ${st.page >= pages ? 'disabled' : ''}>›</button><div class="info">${total ? `${start + 1}–${Math.min(start + size, total)} من ${total}` : ''}${R.loading ? ' • جاري التحميل…' : ''}</div>`;
    if (o.after) o.after(all, dd); icons();
  }
  /* ===== قارئ الـ QR: ماسح USB (يكتب الكود ويضغط Enter وحده) — أو تكتب رقم الدور/الفاتورة — أو كاميرا الجهاز =====
     UI.scan('العنوان', code => {...}, 'شرح') — الكاميرا تحتاج الرابط الآمن https (أو localhost) */
  const JSQR = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js';
  let jsqrWait = null, SCAN = null;
  const jsqr = () => window.jsQR ? Promise.resolve() : (jsqrWait = jsqrWait || new Promise((res, rej) => { const s = document.createElement('script'); s.src = JSQR; s.onload = res; s.onerror = () => { jsqrWait = null; rej(new Error('jsQR')); }; document.head.appendChild(s); }));
  function stopScan() { if (SCAN) { SCAN.stop = true; if (SCAN.stream) SCAN.stream.getTracks().forEach(t => t.stop()); SCAN = null; } }
  function scan(title, onCode, hint) {
    stopScan();
    modal('scan-line', 't-accent', title, hint || 'امسح الـ QR بالماسح أو الكاميرا — أو اكتب رقم الدور أو رقم الفاتورة',
      `<input class="input" id="scanIn" placeholder="الماسح يكتب هنا وحده… أو اكتب الرقم واضغط Enter" autocomplete="off" style="direction:ltr;text-align:center;font-size:18px;height:50px;width:100%">
       <div id="scanCam" style="display:none;margin-top:12px;border-radius:14px;overflow:hidden;background:#000;position:relative"><video id="scanVid" playsinline muted style="width:100%;display:block;max-height:320px;object-fit:cover"></video><div style="position:absolute;inset:18%;border:3px solid rgba(255,255,255,.85);border-radius:16px"></div></div>
       <div id="scanMsg" class="muted" style="font-size:12.5px;margin-top:8px;text-align:center"></div>`,
      '<button class="btn" id="scanCamBtn"><i data-lucide="camera"></i>افتح الكاميرا</button><button class="btn primary" id="scanGo"><i data-lucide="check"></i>تمام</button>');
    const inp = document.getElementById('scanIn'), msg = t => { const m = document.getElementById('scanMsg'); if (m) m.textContent = t; };
    const done = v => { v = String(v || '').trim(); if (!v) return msg('اكتب الرقم أو امسح الـ QR'); stopScan(); close(); onCode(v); };
    setTimeout(() => inp && inp.focus(), 60);
    inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); done(inp.value); } };
    document.getElementById('scanGo').onclick = () => done(inp.value);
    document.getElementById('scanCamBtn').onclick = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return msg('الكاميرا تشتغل على الرابط الآمن (https) بس — استعمل الماسح أو اكتب الرقم');
      const st = SCAN = { stop: false };
      try {
        st.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        const v = document.getElementById('scanVid'); if (!v || st.stop) return stopScan();
        document.getElementById('scanCam').style.display = ''; v.srcObject = st.stream; await v.play();
        let det = null;
        if ('BarcodeDetector' in window) { try { if ((await BarcodeDetector.getSupportedFormats()).includes('qr_code')) det = new BarcodeDetector({ formats: ['qr_code'] }); } catch (e) {} }
        if (!det) await jsqr();
        const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
        msg('وجّه الكاميرا على الـ QR…');
        const tick = async () => {
          if (st.stop || !document.body.contains(v)) return st === SCAN && stopScan(); // الشاشة اتسكّرت ← نطفّوا الكاميرا
          try {
            if (v.readyState >= 2 && v.videoWidth) {
              let val = null;
              if (det) { const r = await det.detect(v); if (r.length) val = r[0].rawValue; }
              else { c.width = v.videoWidth; c.height = v.videoHeight; x.drawImage(v, 0, 0); const q = jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'dontInvert' }); if (q) val = q.data; }
              if (val) return done(val);
            }
          } catch (e) {}
          setTimeout(tick, 200);
        };
        tick();
      } catch (e) { stopScan(); msg('ما قدرناش نفتحوا الكاميرا (' + (e.name || e.message) + ') — استعمل الماسح أو اكتب الرقم'); }
    };
  }
  window.UI = { scan, pager, duty, dutyChip, dutyPanel, DUTY, can, guardTabs, logout, MARK: ARCHES, qr, fillQR, waToast, line, bars, icons, sidebar, withLucide, NAV, kpis, toast, modal, close, load, save, money, hm, esc, tri, TRI, vitals, flagChip, av, patientFile, clock, say, beep };
})();

/* ===== التطبيق على الموبايل (PWA) ===== */
if (!window.PWA && !document.querySelector('script[src$="pwa.js"]')) { const s = document.createElement('script'); s.src = 'js/pwa.js'; s.defer = true; document.head.appendChild(s); }

/* ===== المراسلات الداخلية بين الأقسام ===== */
(function () {
  let D = null, CH = null, N = 0, timer = null;
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const ago = t => { const m = Math.round((Date.now() - t) / 6e4); return m < 1 ? 'توا' : m < 60 ? 'من ' + m + ' د' : m < 1440 ? 'من ' + Math.round(m / 60) + ' س' : new Date(t).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit' }); };
  const isOpen = () => { const p = document.getElementById('dmPanel'), m = document.getElementById('modal'); return !!(p && m && m.classList.contains('open')); };
  const badge = n => document.querySelectorAll('.dm-n').forEach(e => { e.textContent = n > 99 ? '99+' : n; e.classList.toggle('on', n > 0); });
  async function poll() {
    if (document.hidden) return;
    try { const r = await fetch('/api/dm/n'); if (!r.ok) return; const j = await r.json();
      if (j.n > N && N >= 0 && j.last && !isOpen()) { window.UI && UI.toast('📨 ' + j.last.from_name + ': ' + String(j.last.text).slice(0, 60)); window.UI && UI.beep && UI.beep(880); }
      N = j.n; badge(N); if (isOpen()) { await load(); draw(); } } catch (e) {}
  }
  function start() { if (timer) return; N = -1; poll().then(() => { if (N < 0) N = 0; }); timer = setInterval(poll, 5000); document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); }); }
  async function load() { const r = await fetch('/api/dm'); if (r.ok) D = await r.json(); }
  async function open(w) { await load(); if (!D) return UI.toast('⚠ ما قدرناش نفتحوا المراسلات'); CH = w || null; UI.modal('messages-square', 't-accent', 'المراسلات الداخلية', 'بين أقسام المستشفى — كل قسم يشوف محادثاته بس', '<div id="dmPanel"></div>', window.PWA && PWA.push ? '<button class="btn" data-dmpush><i data-lucide="bell"></i>إشعارات على الجهاز هذا</button>' : ''); const b = document.getElementById('mbox'); if (b) b.style.maxWidth = '820px'; draw(); }
  function draw() {
    const el = document.getElementById('dmPanel'); if (!el || !D) return;
    const T = D.threads, cur = CH ? (T.find(t => t.with === CH) || { with: CH, name: CH === 'all' ? '📢 تعميم لكل الأقسام' : ((D.units.find(u => u.id === CH) || {}).name || CH), broadcast: CH === 'all', msgs: [] }) : null;
    const grp = {}; D.units.forEach(u => (grp[u.grp || 'أخرى'] = grp[u.grp || 'أخرى'] || []).push(u));
    el.innerHTML = `<div style="display:grid;grid-template-columns:minmax(200px,1fr) 2fr;gap:14px;min-height:400px">
      <div style="border-inline-end:1px solid var(--line);padding-inline-end:10px;max-height:62vh;overflow:auto">
        <select class="input" id="dmTo" style="margin-bottom:8px"><option value="">✉ رسالة جديدة لقسم…</option>${D.canAll ? '<option value="all">📢 تعميم لكل الأقسام</option>' : ''}${Object.entries(grp).map(([g, L]) => `<optgroup label="${esc(g)}">${L.map(u => `<option value="${esc(u.id)}">${esc(u.name)}</option>`).join('')}</optgroup>`).join('')}</select>
        ${T.map(t => `<button data-dmw="${esc(t.with)}" style="display:flex;gap:8px;width:100%;text-align:right;padding:9px 8px;border:0;border-radius:10px;background:${cur && cur.with === t.with ? 'var(--accent-bg,#eef5fd)' : 'none'};cursor:pointer;font-family:inherit;align-items:center"><span style="flex:1;min-width:0"><b style="display:block;font-size:13.5px">${esc(t.name)}</b><small style="display:block;color:var(--text3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:12px">${t.last.from === D.me.id ? 'انت: ' : ''}${esc(t.last.text)}</small></span><span style="text-align:center;font-size:11px;color:var(--text3)">${ago(t.last.at)}${t.unread ? `<br><b style="background:#e5484d;color:#fff;border-radius:99px;padding:0 6px">${t.unread}</b>` : ''}</span></button>`).join('') || '<p class="muted" style="font-size:13px">ما فيش محادثات لسه — اختار قسم من فوق وابدا</p>'}
      </div>
      <div style="display:flex;flex-direction:column">${cur ? `<b style="font-size:16px;margin-bottom:8px">${esc(cur.name)}</b>
        <div id="dmChat" style="flex:1;display:flex;flex-direction:column;gap:6px;max-height:48vh;overflow:auto;background:var(--soft,#f5f8fc);border-radius:12px;padding:10px">${cur.msgs.map(m => `<div style="max-width:80%;padding:7px 11px;border-radius:12px;line-height:1.7;white-space:pre-wrap;word-break:break-word;${m.from === D.me.id ? 'align-self:flex-start;background:#1d5fb4;color:#fff' : 'align-self:flex-end;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.06)'}"><small style="display:block;opacity:.75;font-size:11px">${esc(m.fromName)} • ${ago(m.at)}${m.from === D.me.id && !cur.broadcast ? (m.read ? ' • ✓✓ اتقرت' : ' • ✓ وصلت') : ''}</small>${esc(m.text)}${m.mrn ? `<a href="records.html?mrn=${encodeURIComponent(m.mrn)}" style="display:inline-block;margin-top:4px;font-size:12px;font-weight:700;color:${m.from === D.me.id ? '#cfe0ff' : '#1d5fb4'}">📁 ملف المريض ${esc(m.mrn)}${window.AB && AB.patName ? ' — ' + esc(AB.patName(AB.read(), m.mrn)) : ''}</a>` : ''}</div>`).join('') || '<p class="muted" style="text-align:center;margin:auto">ابدا المحادثة…</p>'}</div>
        ${cur.broadcast && !D.canAll ? '<p class="muted" style="font-size:12.5px;margin-top:8px">التعميمات للقراءة بس</p>' : `<div style="display:flex;gap:6px;margin-top:8px;align-items:flex-end"><textarea class="input" id="dmTx" rows="2" style="flex:1;min-height:48px" placeholder="اكتب رسالتك… (Enter للإرسال)"></textarea><input class="input" id="dmMrn" placeholder="رقم ملف (اختياري)" style="width:130px;height:48px" list="dmMrnL"><datalist id="dmMrnL">${window.AB && AB.allPatients ? AB.allPatients().slice(0, 300).map(p => `<option value="${esc(p.mrn)}">${esc(p.name)}</option>`).join('') : ''}</datalist><button class="btn primary" data-dmsend style="height:48px"><i data-lucide="send"></i></button></div>`}` : '<p class="muted" style="margin:auto;text-align:center">اختار محادثة، أو اختار قسم من «رسالة جديدة»</p>'}</div></div>`;
    window.UI && UI.icons(); const c = document.getElementById('dmChat'); if (c) c.scrollTop = 1e6;
    if (cur && cur.unread) { fetch('/api/dm/read', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ with: cur.with }) }).then(() => { N = Math.max(0, N - cur.unread); cur.unread = 0; badge(N); }); }
    const tx = document.getElementById('dmTx'); if (tx) { tx.focus(); tx.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendIt(); } }; }
  }
  async function sendIt() {
    const tx = document.getElementById('dmTx'), text = (tx && tx.value || '').trim(); if (!text || !CH) return;
    const r = await fetch('/api/dm', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to: CH, text, mrn: (document.getElementById('dmMrn') || {}).value || '' }) }), j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) return UI.toast('⚠ ' + (j.error || 'ما انبعتتش'));
    await load(); draw();
  }
  document.addEventListener('click', async e => { const t = e.target.closest('[data-dmw],[data-dmsend],[data-dmpush]'); if (!t) return;
    if ('dmpush' in t.dataset) { const r = await PWA.push.enable(); return UI.toast(r.error ? '⚠ ' + r.error : '✓ الإشعارات اتفعّلت على الجهاز هذا — وصلك إشعار تجربة'); } if (t.dataset.dmw) { CH = t.dataset.dmw; return draw(); } sendIt(); });
  document.addEventListener('change', e => { if (e.target.id === 'dmTo' && e.target.value) { CH = e.target.value; draw(); } });
  window.DM = { open, start };
  if (location.hash === '#dm') setTimeout(() => { if (document.querySelector('[data-dm]')) open(); }, 900); // فتح من إشعار المراسلات
})();
