/* «المطلوب منك» — صندوق شغل موحّد لكل قسم + بحث سريع عن أي مريض
   يحسب من نفس البيانات الحية: أي قسم يبعت شي لقسم ثاني، يطلع فوراً عند القسم المستلم
   (عدّاد على زر الجرس، وأرقام جنب الشاشات في القائمة، وصوت + إشعار لما يجي شي جديد) */
(function () {
  'use strict';
  if (window.__inbox) return; window.__inbox = 1;
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const today = t => window.AB && AB.todayKey(t) === AB.todayKey();
  const L = (d, k) => Array.isArray(d[k]) ? d[k] : [];
  const N = (d, k, f) => L(d, k).filter(f).length;
  const ls = (d, k) => d['ls:' + k];
  // [الشاشة اللي تعالج الطلب، النص، الأيقونة، الحساب(d)، عاجل؟]
  const RULES = [
    ['director.html', 'اعتمادات تنتظر توقيع المدير', 'stamp', d => N(d, 'approvals', x => x.status === 'new'), 1],
    ['director.html?t=sec', 'معاملات واردة تحتاج إجراء', 'mail', d => N(d, 'corr', x => x.status === 'new' || x.status === 'action')],
    ['director.html?t=media', 'منشورات مجدولة', 'megaphone', d => N(d, 'posts', x => x.status === 'sched')],
    ['reception.html', 'حجوزات اليوم ما وصلوش لسه', 'calendar-clock', d => N(d, 'bookings', x => x.status === 'booked' && today(x.at))],
    ['access.html', 'طلبات مساعدة (كرسي/مرافقة)', 'accessibility', d => N(d, 'assist', x => x.status === 'new'), 1],
    ['triage.html', 'مرضى دفعوا وينتظروا القياسات', 'heart-pulse', d => N(d, 'bookings', x => x.status === 'waiting' && x.paid && !x.vitals && today(x.arrived || x.at))],
    ['clinic.html', 'مرضى في الانتظار عند الأطباء', 'stethoscope', d => N(d, 'bookings', x => x.status === 'waiting')],
    ['telemed.html', 'استشارات أونلاين تنتظر الطبيب', 'video', d => N(d, 'tele', x => x.status === 'waiting')],
    ['lab.html', 'تحاليل مطلوبة لسه ما طلعتش', 'flask-conical', d => N(d, 'orders', x => x.kind !== 'rad' && !['ready', 'done'].includes(x.status))],
    ['lab.html', 'تحاليل عاجلة', 'siren', d => N(d, 'orders', x => x.kind !== 'rad' && x.urgent && !['ready', 'done'].includes(x.status)), 1],
    ['pacs.html', 'صور أشعة تنتظر التقرير', 'scan', d => N(d, 'orders', x => x.kind === 'rad' && !['ready', 'done'].includes(x.status))],
    ['pharmacy.html', 'وصفات جديدة للصرف', 'pill', d => N(d, 'rx', x => x.status === 'new')],
    ['chronic.html', 'طلبات تجديد أدوية مزمنة', 'repeat', d => N(d, 'refills', x => x.status === 'new')],
    ['stores.html', 'طلبات صرف من الأقسام للمخزن', 'warehouse', d => N(d, 'reqs', x => x.status === 'new')],
    ['stores.html', 'أوامر شراء ما وصلتش', 'truck', d => N(d, 'pos2', x => x.status === 'sent')],
    ['nursing.html', 'نداءات مرضى من الغرف', 'bell-ring', d => N(d, 'nurse', x => x.status === 'new'), 1],
    ['medrec.html', 'جرعات متأجلة تحتاج متابعة', 'clipboard-check', d => N(d, 'mar', x => x.status === 'held' && today(x.at))],
    ['kitchen.html', 'وجبات مطلوبة', 'utensils', d => N(d, 'meals', x => x.status === 'new' || x.status === 'prep')],
    ['pharmacy.html', 'طلبات أدوية من الغرف', 'pill', d => N(d, 'drugreq', x => x.status === 'new' || x.status === 'prep'), 1],
    ['nursing.html', 'أدوية جاهزة تنتظر استلامك', 'package-check', d => N(d, 'drugreq', x => x.status === 'ready')],
    ['wards.html', 'طلبات تنويم من الأطباء', 'bed-double', d => N(d, 'admreq', x => x.status === 'new'), 1],
    ['surgery.html', 'طلبات عمليات تنتظر الجدولة', 'scissors', d => N(d, 'surgreq', x => x.status === 'new'), 1],
    ['wards.html', 'أسرّة تنتظر التنظيف', 'sparkles', d => Object.values(d.beds || {}).filter(b => b && b.status === 'clean').length],
    ['housekeeping.html', 'أدوات تنتظر التعقيم', 'shield-plus', d => (ls(d, 'hosp.cssd') || []).filter(x => x.st === 'used' || x.st === 'wash').length],
    ['bloodbank.html', 'طلبات دم مفتوحة', 'droplet', d => N(d, 'blood', x => x.status === 'new' || x.status === 'crossmatch'), 1],
    ['er.html', 'مرضى طوارئ في الانتظار', 'siren', d => N(d, 'er', x => x.status === 'waiting'), 1],
    ['dispatch.html', 'بلاغات إسعاف مفتوحة', 'ambulance', d => N(d, 'sos', x => !['arrived', 'done', 'closed', 'cancel', 'cancelled'].includes(x.status)), 1],
    ['homecare.html', 'زيارات منزلية مجدولة', 'house-plus', d => N(d, 'homecare', x => x.status === 'sched')],
    ['dialysis.html', 'جلسات غسيل مجدولة', 'activity', d => N(d, 'dialysis', x => x.status === 'sched')],
    ['physio.html', 'جلسات علاج طبيعي مجدولة', 'activity', d => N(d, 'pt', x => x.status === 'sched')],
    ['checkups.html', 'باقات فحص شغالة', 'clipboard-check', d => N(d, 'checkups', x => x.status === 'in')],
    ['network.html', 'إحالات تنتظر رد', 'share-2', d => N(d, 'refs', x => x.status === 'sent' || x.status === 'received')],
    ['billing.html', 'فواتير مرضى ما تدفعتش', 'receipt-text', d => N(d, 'invoices', x => x.status === 'open')],
    ['insurance.html', 'موافقات تأمين مسبقة معلّقة', 'building-2', d => (ls(d, 'hosp.ins.pa') || []).filter(x => x.st === 'pending').length],
    ['finance.html', 'أذونات صرف تنتظر الدفع', 'arrow-up-from-line', d => N(d, 'payv', x => x.status === 'pending')],
    ['finance.html?t=diff', 'فروقات مالية مفتوحة', 'scale', d => N(d, 'diffs', x => x.status === 'open' || x.status === 'review'), 1],
    ['support.html', 'بلاغات دعم فني جديدة', 'monitor-cog', d => N(d, 'tix', x => x.dept !== 'maint' && x.status === 'new')],
    ['support.html?t=maint', 'أوامر صيانة جديدة', 'wrench', d => N(d, 'tix', x => x.dept === 'maint' && x.status === 'new')],
    ['devices.html', 'أعطال أجهزة طبية', 'cpu', d => N(d, 'faults', x => x.status === 'new' || x.status === 'working'), 1],
    ['complaints.html', 'شكاوي جديدة ما اتوزعتش', 'inbox', d => N(d, 'feedback', x => x.status === 'new')],
    ['quality.html', 'حوادث سلامة مرضى جديدة', 'shield-alert', d => N(d, 'incidents', x => x.status === 'new'), 1],
    ['expiry.html', 'ثلاجات حرارتها برا المسموح', 'thermometer', d => window.AB && d.fridge ? AB.fridgeBad(d).length : 0, 1],
    ['infection.html', 'حالات عدوى مفتوحة', 'bug', d => N(d, 'hai', x => x.status === 'open'), 1],
    ['hr.html?t=lic', 'رخص مزاولة تنتهي خلال شهر أو منتهية', 'id-card', () => (window.HD && HD.STAFF || []).filter(s => s.lic && s.lic <= 1).length, 1],
    ['certs.html', 'إجازات مرضية طالعة اليوم', 'file-badge', d => N(d, 'medcerts', x => x.kind === 'sick' && !x.revoked && today(x.at))],
    ['archive.html', 'ملفات معارة متأخرة', 'archive', d => N(d, 'arch', x => x.status === 'borrowed' && x.due < Date.now())],
  ];
  // من السيرفر (مش من المخزن): شؤون العاملين
  let HRX = null, MONX = null, BKX = null;
  const SRV = [
    ['presence.html', 'أجهزة موظفين تنتظر الاعتماد', 'smartphone', () => HRX && HRX.pendingDevices, 1],
    ['presence.html', 'طلبات وشكاوي الموظفين المفتوحة', 'message-square-text', () => HRX && HRX.openRequests],
    ['monitor.html', 'تنبيهات كاميرات ما حدش استلمها', 'cctv', () => MONX, 1],
    ['backup.html', 'النسخ الاحتياطي يحتاج انتباه', 'hard-drive', () => BKX, 1],
  ];

  let open = false, last = null, first = true, pushOn = null;
  function compute() {
    if (!window.UI || !window.AB) return [];
    const d = AB.read();
    const M = window.ME, all = M && (M.admin || (M.pages || []).includes('*')), mine = h => (M.pages || []).some(p => p === h || p.split('?')[0] === h.split('?')[0] && !h.includes('?'));
    return RULES.concat(SRV).filter(r => UI.can(r[0]) && (!all || r[4] || mine(r[0]))).map(([href, t, ic, f, urg]) => { let n = 0; try { n = +f(d) || 0; } catch (e) {} return { href, t, ic, n, urg: !!urg }; }).filter(x => x.n > 0);
  }
  function css() {
    if (document.getElementById('ibx-css')) return;
    const s = document.createElement('style'); s.id = 'ibx-css';
    s.textContent = `.ibx-dock{position:fixed;left:18px;bottom:18px;z-index:60;display:flex;flex-direction:column;gap:10px;align-items:flex-start;font-family:'IBM Plex Sans Arabic',Tahoma,sans-serif}
.ibx-btn{position:relative;width:52px;height:52px;border-radius:16px;border:0;cursor:pointer;display:grid;place-items:center;color:#fff;background:#0a1f44;box-shadow:0 10px 26px rgba(10,31,68,.28)}.ibx-btn svg{width:22px;height:22px}.ibx-btn:hover{background:#173d7d}
.ibx-btn.s{background:#fff;color:#0a1f44;border:1px solid #dbe4f0}.ibx-btn em{position:absolute;top:-6px;right:-6px;min-width:22px;height:22px;padding:0 6px;border-radius:99px;background:#e5484d;color:#fff;font:700 12px/22px 'IBM Plex Sans Arabic';font-style:normal;box-shadow:0 0 0 3px #fff}
.ibx-btn em.ok{background:#0e7c4a}.ibx-btn.ring{animation:ibx-r .6s 3}@keyframes ibx-r{0%,100%{transform:rotate(0)}25%{transform:rotate(-12deg)}75%{transform:rotate(12deg)}}
.ibx-pn{position:fixed;left:18px;bottom:84px;z-index:61;width:min(380px,calc(100vw - 36px));max-height:min(560px,70vh);overflow:auto;background:#fff;border-radius:18px;box-shadow:0 24px 60px rgba(10,31,68,.25);border:1px solid #e3eaf3;direction:rtl;font-family:'IBM Plex Sans Arabic',Tahoma,sans-serif;display:none}
.ibx-pn.on{display:block}.ibx-h{position:sticky;top:0;background:#fff;padding:14px 16px 10px;border-bottom:1px solid #eef2f7;display:flex;align-items:center;gap:8px}.ibx-h b{font-size:15px;color:#0a1f44;flex:1}.ibx-h small{font-size:11.5px;color:#7a8ba6}
.ibx-i{display:flex;align-items:center;gap:10px;padding:11px 16px;text-decoration:none;color:#0b1a33;border-bottom:1px solid #f2f5f9}.ibx-i:hover{background:#f6f9fd}.ibx-i .ic{width:34px;height:34px;border-radius:10px;display:grid;place-items:center;background:#e9f0fa;color:#1d5fb4;flex-shrink:0}.ibx-i .ic svg{width:17px;height:17px}
.ibx-i.u .ic{background:#fdecec;color:#b42318}.ibx-i span{flex:1;font-size:13.5px;line-height:1.5}.ibx-i b{min-width:30px;text-align:center;font-size:14px;color:#0a1f44;background:#f1f5fa;border-radius:9px;padding:3px 8px}.ibx-i.u b{background:#b42318;color:#fff}
.ibx-e{padding:26px 16px;text-align:center;color:#0e7c4a;font-size:14px;line-height:1.8}.ibx-f{padding:10px 16px;font-size:12px;color:#7a8ba6;display:flex;gap:8px;align-items:center}.ibx-f button{margin-inline-start:auto;border:0;background:#eef3fa;color:#1d5fb4;border-radius:9px;padding:6px 10px;font:600 12px 'IBM Plex Sans Arabic';cursor:pointer}
.nav em.ibx{font-style:normal;margin-inline-start:auto;background:#e5484d;color:#fff;border-radius:99px;font-size:11px;font-weight:700;min-width:20px;height:20px;line-height:20px;text-align:center;padding:0 6px}
.ps-in{width:100%;height:46px;border-radius:12px;border:1.5px solid #dbe4f0;padding:0 14px;font:500 15px 'IBM Plex Sans Arabic';outline:0}.ps-in:focus{border-color:#1d5fb4}
.ps-r{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:12px;cursor:pointer;border:1px solid #eef2f7;margin-top:8px}.ps-r:hover{background:#f6f9fd;border-color:#cfe0f7}.ps-r small{display:block;color:#6b7d99;font-size:12px}
.ps-w{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}.ps-w span{font-size:11.5px;border-radius:99px;padding:2px 9px;background:#eef3fa;color:#1d5fb4;font-weight:600}.ps-w span.r{background:#fdecec;color:#b42318}.ps-w span.g{background:#e7f7ee;color:#0e7c4a}
@media print{.ibx-dock,.ibx-pn{display:none!important}}`;
    document.head.appendChild(s);
  }
  function badges(list) {
    const by = {}; list.forEach(x => { by[x.href] = (by[x.href] || 0) + x.n; });
    document.querySelectorAll('.nav[href]').forEach(a => {
      const h = a.getAttribute('href'); let em = a.querySelector('em.ibx');
      if (by[h]) { if (!em) { em = document.createElement('em'); em.className = 'ibx'; a.appendChild(em); } em.textContent = by[h] > 99 ? '99+' : by[h]; }
      else if (em) em.remove();
    });
  }
  function notify(txt) {
    if (window.UI) UI.beep(740);
    try { if ('Notification' in window && Notification.permission === 'granted' && document.hidden) new Notification('مستشفى بيروت — شغل جديد', { body: txt, icon: 'img/logo-mark.svg', tag: 'ibx' }); } catch (e) {}
  }
  function render() {
    const list = compute(), tot = list.reduce((s, x) => s + x.n, 0), urg = list.filter(x => x.urg).reduce((s, x) => s + x.n, 0);
    badges(list);
    const btn = document.getElementById('ibx-b'); if (!btn) return;
    btn.querySelector('em').textContent = tot > 99 ? '99+' : tot; btn.querySelector('em').className = tot ? '' : 'ok';
    btn.title = tot ? `المطلوب منك: ${tot}` : 'ما فيش شي معلّق';
    // شي جديد وصل؟ (زيادة في أي بند) → صوت + إشعار
    const cur = {}; list.forEach(x => { cur[x.href + x.t] = x.n; });
    if (last && !first) { const up = list.filter(x => x.n > (last[x.href + x.t] || 0)); if (up.length) { btn.classList.remove('ring'); void btn.offsetWidth; btn.classList.add('ring'); notify(up.map(x => x.t + ' (' + x.n + ')').join('، ')); } }
    last = cur; first = false;
    const pn = document.getElementById('ibx-p');
    pn.innerHTML = `<div class="ibx-h"><b>المطلوب منك توّا</b><small>${urg ? `<span style="color:#b42318;font-weight:700">${urg} عاجل</span> • ` : ''}يتحدّث وحده</small></div>` +
      (list.length ? list.sort((a, b) => b.urg - a.urg || b.n - a.n).map(x => `<a class="ibx-i ${x.urg ? 'u' : ''}" href="${esc(x.href)}"><span class="ic"><i data-lucide="${x.ic}"></i></span><span>${esc(x.t)}</span><b>${x.n}</b></a>`).join('')
        : '<div class="ibx-e">✓ ما فيش شي معلّق على قسمك توّا<br><small style="color:#7a8ba6">أي طلب يوصلك من قسم ثاني يطلع هنا فوراً</small></div>') +
      `<div class="ibx-f">كل رقم مربوط بالقسم اللي بعته${window.PWA && !pushOn ? '<button id="ibx-n">🔔 فعّل الإشعارات على هذا الجهاز</button>' : ''}</div>`;
    const nb = document.getElementById('ibx-n'); if (nb) nb.onclick = () => PWA.push.enable().then(r => { if (r.ok) { pushOn = true; UI.toast('✓ الإشعارات تفعّلت على هذا الجهاز'); } else UI.toast('⚠ ' + r.error); render(); }).catch(() => UI.toast('⚠ ما قدرناش نفعّلوا الإشعارات'));
    if (window.PWA && pushOn === null) { pushOn = false; PWA.push.state().then(x => { pushOn = x === 'on'; if (pushOn) render(); }); }
    if (window.UI) UI.icons();
  }
  /* ===== بحث سريع عن مريض: وين هو توّا في المستشفى ===== */
  function patients(d) {
    const m = new Map();
    (window.HD && HD.PATIENTS || []).forEach(p => m.set(p.mrn, p));
    Object.entries(d.guests || {}).forEach(([k, p]) => m.set(k, Object.assign({ mrn: k }, p)));
    return [...m.values()];
  }
  function where(d, mrn) {
    const w = [], tb = L(d, 'bookings').filter(b => b.mrn === mrn && today(b.at));
    const BS = { booked: 'محجوز اليوم', waiting: 'ينتظر عند الطبيب', in: 'داخل الكشف توّا', done: 'خلّص الكشف اليوم' };
    tb.forEach(b => w.push([BS[b.status] || b.status, b.status === 'in' ? 'g' : '', (window.HD && HD.doc(b.doctor) || {}).name]));
    const bed = Object.entries(d.beds || {}).find(([, b]) => b && b.mrn === mrn); if (bed) w.push(['منوّم: ' + HD.bedLabel(bed[0]), 'g']);
    if (L(d, 'er').some(x => x.mrn === mrn && x.status !== 'done')) w.push(['في الطوارئ', 'r']);
    const lab = L(d, 'orders').filter(o => o.mrn === mrn && !['ready', 'done'].includes(o.status)).length; if (lab) w.push([lab + ' تحليل/أشعة قيد التنفيذ', '']);
    const rdy = L(d, 'orders').filter(o => o.mrn === mrn && o.status === 'ready' && today(o.ready || o.at)).length; if (rdy) w.push([rdy + ' نتيجة جاهزة اليوم', 'g']);
    if (L(d, 'rx').some(r => r.mrn === mrn && r.status === 'new')) w.push(['وصفة تنتظر الصيدلية', '']);
    const inv = L(d, 'invoices').filter(i => i.mrn === mrn && i.status === 'open'); if (inv.length) w.push(['فاتورة ما تدفعتش', 'r']);
    return w;
  }
  function search() {
    if (!window.UI || !window.AB) return;
    UI.modal('search', 't-blue', 'بحث عن مريض', 'بالاسم أو رقم الملف أو الهاتف — ويوريك وين المريض توّا', '<input class="ps-in" id="ps-q" placeholder="اكتب اسم المريض أو رقم الملف…" autocomplete="off"><div id="ps-r"></div>');
    const q = document.getElementById('ps-q'), out = document.getElementById('ps-r');
    const run = () => {
      const d = AB.read(), s = q.value.trim().toLowerCase(); if (s.length < 2) { out.innerHTML = '<div style="color:#8a9bb5;font-size:13px;padding:12px 2px">اكتب حرفين على الأقل…</div>'; return; }
      const r = patients(d).filter(p => [p.name, p.mrn, p.phone].some(v => String(v || '').toLowerCase().includes(s))).slice(0, 12);
      out.innerHTML = r.map(p => { const w = where(d, p.mrn); return `<div class="ps-r" data-mrn="${esc(p.mrn)}">${UI.av(p.name, 38)}<div style="flex:1;min-width:0"><b style="font-size:14px;color:#0a1f44">${esc(p.name)}</b><small>${esc(p.mrn)}${p.phone ? ' • ' + esc(p.phone) : ''}${p.age ? ' • ' + p.age + ' سنة' : ''}</small><div class="ps-w">${w.map(([t, c, x]) => `<span class="${c}">${esc(t)}${x ? ' — ' + esc(x) : ''}</span>`).join('') || '<span style="background:#f1f5fa;color:#6b7d99">ما عندهش شي اليوم</span>'}</div></div></div>`; }).join('') || '<div style="color:#8a9bb5;font-size:13px;padding:12px 2px">ما لقيناش مريض بهذا الاسم أو الرقم</div>';
      UI.icons();
    };
    q.oninput = run; run(); setTimeout(() => q.focus(), 50);
    out.onclick = e => { const r = e.target.closest('[data-mrn]'); if (r) UI.patientFile(r.dataset.mrn); };
  }
  function canSearch() { const M = window.ME; return !M || M.admin || ['reception.html', 'patients.html', 'records.html', 'clinic.html', 'nursing.html', 'archive.html', 'billing.html', 'er.html', 'lab.html', 'pharmacy.html', 'wards.html', 'icu.html'].some(p => UI.can(p)); }
  function start() {
    if (document.getElementById('ibx-b') || !document.querySelector('.nav[href]') || !window.AB) return;
    css();
    const dock = document.createElement('div'); dock.className = 'ibx-dock';
    dock.innerHTML = `<button class="ibx-btn" id="ibx-b" title="المطلوب منك"><i data-lucide="bell"></i><em class="ok">0</em></button>` + (canSearch() ? `<button class="ibx-btn s" id="ibx-s" title="بحث عن مريض (Ctrl+K)"><i data-lucide="search"></i></button>` : '');
    document.body.appendChild(dock);
    const pn = document.createElement('div'); pn.className = 'ibx-pn'; pn.id = 'ibx-p'; document.body.appendChild(pn);
    document.getElementById('ibx-b').onclick = () => { open = !open; pn.classList.toggle('on', open); };
    document.addEventListener('click', e => { if (open && !e.target.closest('#ibx-p,#ibx-b')) { open = false; pn.classList.remove('on'); } });
    const sb = document.getElementById('ibx-s'); if (sb) sb.onclick = search;
    document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K') && canSearch()) { e.preventDefault(); search(); } });
    AB.on(() => render()); render(); setInterval(render, 30000);
    if (UI.can('monitor.html')) { const mn = () => fetch('/api/mon/events').then(r => r.ok ? r.json() : null).then(j => { if (Array.isArray(j)) { MONX = j.filter(e => !e.ack_by).length; render(); } }).catch(() => {}); mn(); setInterval(mn, 60000); }
    // مدير المنظومة: لو النسخ الاحتياطي ما تحدّثش أو المكان الثاني فشل أو مش محدد
    if (window.ME && ME.admin) { const bk = () => fetch('/api/admin/backups').then(r => r.ok ? r.json() : null).then(j => { if (j) { const last = j.list[0], ok = last && Date.now() - last.at < 26 * 36e5 && j.dir && !j.mirrorErr && Date.now() - j.mirrorOk < 26 * 36e5; BKX = ok ? 0 : 1; render(); } }).catch(() => {}); bk(); setInterval(bk, 30 * 60000); }
    if (UI.can('presence.html')) { const hr = () => fetch('/api/presence/hr/board').then(r => r.ok ? r.json() : null).then(j => { if (j) { HRX = { pendingDevices: j.pendingDevices, openRequests: j.openRequests }; render(); } }).catch(() => {}); hr(); setInterval(hr, 60000); }
  }
  window.INBOX = { start, compute, search, where, patients, RULES };
  if (document.querySelector('.nav[href]')) start();
  document.addEventListener('ui:sidebar', start);
})();

/* «عندك حالة» — رسالة واضحة على شاشة القسم اللي عليه الدور، باسم المريض.
   تشتغل على أي جهاز وأي شاشة (حتى اللي ما فيهاش جرس)، وتقعد لين تضغط «تمام» أو تخلص الحالة */
(function () {
  'use strict';
  if (window.__cases) return; window.__cases = 1;
  const L = (d, k) => Array.isArray(d[k]) ? d[k] : [];
  const today = t => AB.todayKey(t) === AB.todayKey();
  const open = o => !['ready', 'done'].includes(o.status);
  const test = o => ((HD.test && HD.test(o.test)) || {}).name || o.test;
  // لكل قسم: [المفتاح، رقم ملف المريض، شن المطلوب، الشاشة]
  const BY = {
    treasury: d => L(d, 'invoices').filter(i => i.status === 'open' && (i.items || []).length).map(i => ['inv:' + i.id + ':' + i.items.length, i.mrn, 'مبلغ للتحصيل: ' + i.items.map(x => x.name).join('، '), 'billing.html']),
    opd: d => L(d, 'bookings').filter(b => b.status === 'waiting' && today(b.arrived || b.at) && (b.paid || b.vitals)).map(b => b.vitals ? ['vit:' + b.id, b.mrn, 'القياسات تسجلت، جاهز للكشف', 'clinic.html'] : ['paid:' + b.id, b.mrn, 'دفع الكشف، ينتظر القياسات', 'triage.html'])
      .concat(L(d, 'orders').filter(o => o.status === 'ready' && today(o.ready || o.at)).map(o => ['res:' + o.id, o.mrn, 'نتيجة جاهزة: ' + test(o), 'clinic.html'])),
    lab: d => L(d, 'orders').filter(o => o.kind !== 'rad' && open(o)).map(o => ['ord:' + o.id, o.mrn, 'تحليل مطلوب: ' + test(o), 'lab.html']),
    rad: d => L(d, 'orders').filter(o => o.kind === 'rad' && open(o)).map(o => ['ord:' + o.id, o.mrn, 'أشعة مطلوبة: ' + test(o), 'pacs.html']),
    inpatient: d => L(d, 'admreq').filter(q => q.status === 'new').map(q => ['aq:' + q.id, q.mrn, (q.urgent ? 'عاجل — ' : '') + 'طلب تنويم: ' + q.note, 'wards.html']),
    or: d => L(d, 'surgreq').filter(q => q.status === 'new').map(q => ['sq:' + q.id, q.mrn, (q.urgent ? 'عاجل — ' : '') + 'طلب عملية: ' + q.note, 'surgery.html']),
    pharm: d => L(d, 'rx').filter(r => r.status === 'new').map(r => ['rx:' + r.id, r.mrn, 'وصفة للصرف', 'pharmacy.html']).concat(L(d, 'drugreq').filter(r => r.status === 'new').map(r => ['dr:' + r.id, r.mrn, (r.urgent ? 'عاجل — ' : '') + 'طلب أدوية للغرفة: ' + r.items.map(i => i.drug).join('، '), 'pharmacy.html'])),
    director: d => L(d, 'approvals').filter(a => a.status === 'new').map(a => ['ap:' + a.id, null, 'طلب ينتظر اعتمادك: ' + (a.title || a.subject || ''), 'director.html'])
  };
  const recv = d => L(d, 'drugreq').filter(r => r.status === 'ready' || (r.status === 'rejected' && today(r.rejAt || r.at))).map(r => ['drr:' + r.id + r.status, r.mrn, r.status === 'ready' ? 'أدويتك جاهزة، استلمها من الصيدلية وأكّد التسليم' : 'الصيدلية اعتذرت: ' + (r.rejectWhy || ''), 'nursing.html']);
  const NT = { call: 'نداء من الغرفة', pain: 'مريض عنده ألم', help: 'يحتاج مساعدة', urgent: 'عاجل!', meal: 'طلب أكل', water: 'طلب من الغرفة', visit: 'تصريح زيارة' };
  const rooms = d => L(d, 'nurse').filter(c => c.status === 'new' && today(c.at)).map(c => ['nc:' + c.id, (d.beds[c.bed] || {}).mrn || null, HD.bedLabel(c.bed) + ' — ' + (NT[c.type] || 'طلب') + (c.note ? ': ' + c.note : ''), 'nursing.html']);
  const recv2 = d => recv(d).concat(rooms(d));
  ['nursing', 'icu'].forEach(u => { BY[u] = recv2; }); BY.inpatient = (f => d => f(d).concat(recv2(d)))(BY.inpatient);
  const here = location.pathname.split('/').pop();
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const KEY = () => 'hosp.cases.' + ME.username;
  const seen = () => { try { return JSON.parse(localStorage.getItem(KEY()) || '[]'); } catch (e) { return []; } };
  let box = null, rung = new Set(), list = [];
  function show() {
    const f = BY[ME.unit]; if (!f) return;
    const d = AB.read(), done = new Set(seen());
    try { list = f(d).filter(c => !done.has(c[0])); } catch (e) { list = []; }
    if (!box) {
      const s = document.createElement('style');
      s.textContent = `.cs{position:fixed;top:14px;left:14px;z-index:90;width:min(360px,calc(100vw - 28px));max-height:70vh;overflow:auto;background:#fff;color:#0b1a33;border:2px solid #e5484d;border-radius:16px;box-shadow:0 18px 50px rgba(10,31,68,.3);direction:rtl;font-family:'IBM Plex Sans Arabic',Tahoma,sans-serif}.cs h4{margin:0;padding:11px 14px;background:#e5484d;color:#fff;font-size:15px}.cs a,.cs .r{display:block;padding:9px 14px;border-bottom:1px solid #eef2f7;text-decoration:none;color:inherit;font-size:13px;line-height:1.6}.cs b{display:block;font-size:14px}.cs button{margin:10px 14px;padding:8px 22px;border:0;border-radius:10px;background:#0a1f44;color:#fff;font:600 13px inherit;cursor:pointer}@media print{.cs{display:none}}`;
      document.head.appendChild(s);
      box = document.createElement('div'); box.className = 'cs'; box.setAttribute('role', 'alert'); document.body.appendChild(box);
      box.onclick = e => { if (e.target.closest('button')) { try { localStorage.setItem(KEY(), JSON.stringify(seen().concat(list.map(c => c[0])).slice(-500))); } catch (x) {} show(); } };
    }
    box.hidden = !list.length; if (!list.length) return;
    box.innerHTML = `<h4>🔔 عندك ${list.length === 1 ? 'حالة' : list.length + ' حالات'}</h4>` + list.slice(-6).reverse().map(([, mrn, text, href]) => {
      const body = `<b>${esc(mrn ? AB.patName(d, mrn) : 'طلب جديد')}</b>${esc(text)}`;
      return href === here ? `<div class="r">${body}</div>` : `<a href="${href}">${body} ←</a>`;
    }).join('') + '<button type="button">تمام، شفتها</button>';
    if (list.some(c => !rung.has(c[0]))) { list.forEach(c => rung.add(c[0])); if (window.UI && UI.beep) UI.beep(880); }
  }
  let tries = 0;
  (function wait() { if (window.AB && window.ME && ME.username && window.HD && document.body) { AB.on(show); show(); setInterval(show, 20000); } else if (tries++ < 100) setTimeout(wait, 200); })();
})();

/* زر «المساعد الذكي» في كل شاشة — يظهر لما يكون مفعّل (ولمدير المنظومة دايماً باش يعدّل الإعدادات) */
(function () {
  'use strict';
  if (window.__aiui) return; window.__aiui = 1;
  const el = (tag, css, text) => { const e = document.createElement(tag); if (css) e.style.cssText = css; if (text) e.textContent = text; return e; };
  const BTN = 'font:600 13.5px inherit;border:0;border-radius:10px;padding:8px 12px;cursor:pointer;';
  function build(st) {
    const font = "direction:rtl;font-family:'IBM Plex Sans Arabic',Tahoma,sans-serif;";
    const fab = el('button', font + BTN + 'position:fixed;right:16px;bottom:16px;z-index:70;background:#6d28d9;color:#fff;box-shadow:0 10px 26px rgba(76,29,149,.35)', '✨ المساعد الذكي');
    const box = el('div', font + 'position:fixed;right:16px;bottom:70px;z-index:71;width:min(420px,calc(100vw - 32px));max-height:75vh;overflow:auto;background:#fff;color:#0b1a33;border:1px solid #ddd6fe;border-radius:16px;box-shadow:0 20px 60px rgba(10,31,68,.3);padding:14px;display:none;line-height:1.7');
    fab.onclick = () => { box.style.display = box.style.display === 'none' ? 'block' : 'none'; if (sel && box.style.display === 'block') fill(); };
    let sel = null, fill = () => {};
    if (st.admin) { const a = el('a', 'display:block;font-size:13px;margin-bottom:8px;color:#6d28d9', 'إعدادات المساعد (مدير المنظومة)'); a.href = 'ai.html'; box.append(a); }
    if (!st.on) box.append(el('div', 'font-size:14px', 'المساعد مش مفعّل لسه. افتح الإعدادات ودخّل المفتاح.'));
    else {
      if (st.patients && window.AB) {
        sel = el('select', 'width:100%;height:40px;border:1.5px solid #dbe4f0;border-radius:10px;margin-bottom:8px;font:inherit');
        fill = () => { const cur = sel.value; sel.textContent = ''; sel.append(new Option('بدون ملف مريض', '')); AB.allPatients().forEach(p => sel.append(new Option(p.name + ' — ' + p.mrn, p.mrn))); sel.value = cur; };
        box.append(sel);
      }
      const q = el('textarea', 'width:100%;box-sizing:border-box;min-height:80px;border:1.5px solid #dbe4f0;border-radius:10px;padding:8px;font:inherit;font-size:15px');
      q.placeholder = 'اكتب سؤالك…';
      const row = el('div', 'display:flex;flex-wrap:wrap;gap:6px;margin:8px 0');
      const out = el('div', 'white-space:pre-wrap;font-size:14px;background:#f8f7ff;border-radius:10px;padding:10px;display:none');
      const go = el('button', BTN + 'background:#0a1f44;color:#fff', 'اسأل');
      const quick = (label, text) => { const b = el('button', BTN + 'background:#ede9fe;color:#4c1d95', label); b.onclick = () => { q.value = text; q.focus(); }; return b; };
      row.append(go);
      if (sel) row.append(quick('لخّص الملف', 'لخّص ملف المريض، ونبّهني لأي شي يحتاج انتباه.'), quick('مسودة تقرير', 'اكتب مسودة تقرير طبي من البيانات المرفقة.'));
      row.append(quick('شغل اليوم', 'رتّبلي شغل قسمي اليوم حسب الأولوية.'));
      go.onclick = async () => {
        if (!q.value.trim()) { out.style.display = 'block'; out.textContent = '⚠ اكتب سؤالك الأول'; return; }
        go.disabled = true; out.style.display = 'block'; out.textContent = 'يفكّر…';
        try {
          const r = await fetch('/api/ai/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question: q.value, mrn: sel ? sel.value : '' }) }), j = await r.json();
          out.textContent = r.ok ? j.answer + (j.cut ? '\n\n(الرد انقطع لأنه طويل)' : '') : '⚠ ' + (j.error || 'خطأ');
        } catch (e) { out.textContent = '⚠ ما فيش اتصال'; }
        go.disabled = false;
      };
      box.append(q, row, out, el('div', 'font-size:12px;color:#7a8ba6;margin-top:8px', 'مسودة من ذكاء اصطناعي، ممكن تغلط. راجعها قبل ما تعتمدها.'));
    }
    document.body.append(fab, box);
  }
  let tries = 0;
  (function wait() {
    if (window.ME && ME.username && !ME.room_bed && !ME.patient_mrn && document.body) return fetch('/api/ai/status').then(r => r.ok ? r.json() : null).then(s => { if (s && (s.on || s.admin)) build(s); }).catch(() => {});
    if (tries++ < 100) setTimeout(wait, 200);
  })();
})();

/* «تنبيهات ذكية» — قواعد ثابتة على بيانات المنظومة (مجانية، وما يطلع شي برّا المستشفى):
   تأخير، قياسات خارج الطبيعي، حساسية من دواء، مخزون ناقص. كل حساب يشوف تنبيهات شاشاته بس */
(function () {
  'use strict';
  if (window.__smart) return; window.__smart = 1;
  // الحدود (بالدقائق) — تتعدل من هنا بعد ما يأكدها المستشفى
  const MIN = { doctor: 30, vitals: 15, urgentTest: 60, test: 180, rx: 20, request: 30, invoice: 30, approval: 24 * 60 };
  const ALLERGY = { 'بنسلين': ['أموكسيسيلين 500', 'سيفترياكسون 1 جم'], 'أسبرين': ['إيبوبروفين 400', 'ديكلوفيناك 75'] }; // نفس قائمة clinic.html
  const L = (d, k) => Array.isArray(d[k]) ? d[k] : [];
  const today = t => AB.todayKey(t) === AB.todayKey();
  const age = t => t ? Math.floor((Date.now() - t) / 60000) : 0;
  const ago = m => m < 60 ? m + ' دقيقة' : m < 1440 ? Math.floor(m / 60) + ' ساعة' : Math.floor(m / 1440) + ' يوم';
  const test = o => ((HD.test && HD.test(o.test)) || {}).name || o.test;
  // قياسات خارج الطبيعي (للمراجعة، مش تشخيص). النبض والضغط للكبار بس
  function bad(v, years) {
    const out = [], adult = !(years && years < 14), bp = String(v.bp || '').split('/').map(Number);
    if (v.spo2 && v.spo2 < 92) out.push('الأكسجين ' + v.spo2 + '%');
    if (v.temp && (v.temp >= 39 || v.temp <= 35)) out.push('الحرارة ' + v.temp);
    if (adult && bp.length === 2 && (bp[0] >= 180 || bp[1] >= 110 || bp[0] <= 90)) out.push('الضغط ' + v.bp);
    if (adult && v.hr && (v.hr >= 120 || v.hr <= 45)) out.push('النبض ' + v.hr);
    if (v.sug && (v.sug >= 300 || v.sug <= 60)) out.push('السكر ' + v.sug);
    return out;
  }
  function compute(d, can) {
    const A = [];
    // add(الشاشة، خطير؟، مفتاح، رقم الملف، النص)
    const add = (href, red, key, mrn, text) => { if (can(href)) A.push({ href, red, key, mrn, text }); };
    const late = (list, time, limit, fn) => list.forEach(x => { const m = age(time(x)); if (m >= limit) fn(x, m); });
    L(d, 'bookings').filter(b => ['waiting', 'in'].includes(b.status) && today(b.arrived || b.at)).forEach(b => {
      if (b.vitals) { const w = bad(b.vitals, (AB.person(d, b.mrn) || {}).age); if (w.length) add('clinic.html', 1, 'v:' + b.id, b.mrn, 'قياسات خارج الطبيعي: ' + w.join('، ') + ' — يشوفه الطبيب قبل غيره'); }
      if (b.status !== 'waiting') return;
      const m = age(b.arrived);
      if (!b.vitals && b.paid && m >= MIN.vitals) add('triage.html', 0, 'nv:' + b.id, b.mrn, 'دافع وينتظر القياسات من ' + ago(m));
      if (m >= MIN.doctor) add(can('clinic.html') ? 'clinic.html' : 'reception.html', 0, 'w:' + b.id, b.mrn, 'ينتظر من ' + ago(m) + ' وما دخلش للطبيب');
    });
    const tests = L(d, 'orders').filter(o => !['ready', 'done'].includes(o.status));
    tests.forEach(o => { const m = age(o.at); if (m >= (o.urgent ? MIN.urgentTest : MIN.test)) add(o.kind === 'rad' ? 'pacs.html' : 'lab.html', o.urgent ? 1 : 0, 'o:' + o.id, o.mrn, (o.urgent ? 'عاجل ومتأخر: ' : 'متأخر: ') + test(o) + ' من ' + ago(m)); });
    L(d, 'orders').filter(o => o.status === 'ready' && today(o.ready || o.at) && o.result && o.result.flag && o.result.flag !== 'ok').forEach(o => add('clinic.html', 1, 'f:' + o.id, o.mrn, 'نتيجة مش طبيعية: ' + test(o)));
    L(d, 'rx').filter(r => r.status === 'new').forEach(r => {
      const al = (AB.person(d, r.mrn) || {}).allergies || [];
      const hit = (r.items || []).map(i => i.drug).filter(n => al.some(a => (ALLERGY[a] || []).includes(n) || String(n).includes(a)));
      if (hit.length) add('pharmacy.html', 1, 'al:' + r.id, r.mrn, 'خطر حساسية: ' + hit.join('، ') + ' — المريض عنده حساسية من ' + al.join('، ') + '. ما تصرفش قبل ما ترجع للطبيب');
      const m = age(r.at); if (m >= MIN.rx) add('pharmacy.html', 0, 'rx:' + r.id, r.mrn, 'وصفة تنتظر الصرف من ' + ago(m));
    });
    // المخزون: سطر واحد للي خلص وسطر للناقص، باش ما يغرقوش باقي التنبيهات
    const stock = (Array.isArray(d['ls:hosp.pharm.stock']) ? d['ls:hosp.pharm.stock'] : []).filter(x => x.min > 0 && x.stock < x.min);
    const names = list => list.slice(0, 6).map(x => x.name).join('، ') + (list.length > 6 ? ' وغيرها' : '');
    const out = stock.filter(x => x.stock <= 0), low = stock.filter(x => x.stock > 0);
    if (out.length) add('pharmacy.html', 1, 'st0:' + out.length, null, 'أصناف خلصت من المخزون (' + out.length + '): ' + names(out));
    if (low.length) add('pharmacy.html', 0, 'st1:' + low.length, null, 'أصناف تحت الحد الأدنى (' + low.length + '): ' + names(low));
    late(L(d, 'drugreq').filter(r => r.status === 'new' || r.status === 'prep'), r => r.at, MIN.rx, (r, m) => add('pharmacy.html', r.urgent ? 1 : 0, 'dr:' + r.id, r.mrn, 'طلب أدوية الغرفة ' + (window.HD ? HD.bedLabel(r.bed) : '') + ' ينتظر من ' + ago(m)));
    late(L(d, 'drugreq').filter(r => r.status === 'ready'), r => r.readyAt || r.at, 30, (r, m) => add('nursing.html', 0, 'drr:' + r.id, r.mrn, 'أدوية جاهزة من ' + ago(m) + ' وما اتسلمتش'));
    late(L(d, 'admreq').filter(q => q.status === 'new'), q => q.at, MIN.request, (q, m) => add('wards.html', q.urgent ? 1 : 0, 'aq:' + q.id, q.mrn, 'طلب تنويم ما تنفذش من ' + ago(m)));
    late(L(d, 'surgreq').filter(q => q.status === 'new'), q => q.at, MIN.request, (q, m) => add('surgery.html', q.urgent ? 1 : 0, 'sq:' + q.id, q.mrn, 'طلب عملية ما تجدولش من ' + ago(m)));
    late(L(d, 'invoices').filter(i => i.status === 'open' && (i.items || []).length), i => i.at, MIN.invoice, (i, m) => add('billing.html', 0, 'inv:' + i.id, i.mrn, 'فاتورة ما تحصلتش من ' + ago(m)));
    late(L(d, 'approvals').filter(a => a.status === 'new'), a => a.at, MIN.approval, (a, m) => add('director.html', 0, 'ap:' + a.id, null, 'اعتماد ينتظر من ' + ago(m) + ': ' + (a.title || a.subject || '')));
    return A.sort((a, b) => b.red - a.red);
  }
  window.SMART = { compute, bad };

  const here = location.pathname.split('/').pop();
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  let fab, box, open = false, rung = new Set();
  function build() {
    const s = el('style');
    s.textContent = `.sm-f,.sm-p{position:fixed;right:16px;z-index:69;direction:rtl;font-family:'IBM Plex Sans Arabic',Tahoma,sans-serif}.sm-f{bottom:70px;border:0;border-radius:10px;padding:8px 12px;font-size:13.5px;font-weight:600;cursor:pointer;background:#b45309;color:#fff;box-shadow:0 10px 26px rgba(120,53,15,.35)}.sm-f.red{background:#b42318}.sm-p{bottom:118px;z-index:72;width:min(400px,calc(100vw - 32px));max-height:65vh;overflow:auto;background:#fff;color:#0b1a33;border:1px solid #fed7aa;border-radius:16px;box-shadow:0 20px 60px rgba(10,31,68,.3);line-height:1.6}.sm-p h4{margin:0;padding:11px 14px;font-size:15px;border-bottom:1px solid #eef2f7}.sm-p a,.sm-p .r{display:block;padding:9px 14px;border-bottom:1px solid #eef2f7;border-right:4px solid #f59e0b;color:inherit;text-decoration:none;font-size:13px}.sm-p .red{border-right-color:#b42318;background:#fff5f5}.sm-p b{display:block;font-size:14px}.sm-p small{display:block;padding:8px 14px;color:#7a8ba6}.sm-f[hidden],.sm-p[hidden]{display:none}@media print{.sm-f,.sm-p{display:none}}`;
    document.head.appendChild(s);
    fab = el('button', 'sm-f'); fab.type = 'button'; box = el('div', 'sm-p');
    fab.onclick = () => { open = !open; box.hidden = !open; };
    box.hidden = true;
    document.body.append(box, fab);
  }
  function show() {
    const d = AB.read();
    let list = [];
    try { list = compute(d, h => !!(window.UI && UI.can(h))); } catch (e) { console.error('smart', e); }
    if (!fab) build();
    fab.hidden = !list.length; if (!list.length) { open = false; box.hidden = true; return; }
    const red = list.filter(a => a.red);
    fab.textContent = '⚠ تنبيهات ذكية (' + list.length + ')'; fab.className = 'sm-f' + (red.length ? ' red' : '');
    box.textContent = ''; box.append(el('h4', '', red.length ? red.length + ' خطيرة من ' + list.length : list.length + ' تنبيهات'));
    list.slice(0, 40).forEach(a => {
      const row = el(a.href === here ? 'div' : 'a', (a.href === here ? 'r' : '') + (a.red ? ' red' : ''));
      if (a.href !== here) row.href = a.href;
      row.append(el('b', '', a.mrn ? AB.patName(d, a.mrn) : 'تنبيه'), document.createTextNode(a.text));
      box.append(row);
    });
    box.append(el('small', '', 'تنبيهات آلية بقواعد ثابتة للمساعدة، والقرار للموظف المختص.'));
    if (red.some(a => !rung.has(a.key))) { red.forEach(a => rung.add(a.key)); if (window.UI && UI.beep) UI.beep(660); }
  }
  let tries = 0;
  (function wait() { if (window.AB && window.ME && ME.username && window.HD && window.UI && document.body) { AB.on(show); show(); setInterval(show, 30000); } else if (tries++ < 100) setTimeout(wait, 200); })();
})();
