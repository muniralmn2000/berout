/* إشعارات الأحداث المهمة على الموبايل — السيرفر يلاحظ التغيير ويبعت لصاحبه
   المريض: نتيجة جاهزة، دواك جاهز، موعدك اتحجز، وتذكير قبل الموعد بيوم
   الطبيب: نتيجة مريضه جاهزة (وتنبيه لو القيمة مش طبيعية)
   الأقسام: وصفة جديدة للصيدلية، طلب جديد للمختبر/الأشعة، حالة طارئة للطوارئ
   التسلسل: مبلغ جديد ← الخزينة • دفع ← القسم اللي بعده • قياسات ← الطبيب */
'use strict';
module.exports = function ({ db, PUSH, HD, itemOf, kv }) {
  db.exec('CREATE TABLE IF NOT EXISTS push_sent(k TEXT PRIMARY KEY, at INTEGER)');
  const once = k => { try { db.prepare('INSERT INTO push_sent(k,at) VALUES(?,?)').run(k, Date.now()); return true; } catch (e) { return false; } };
  const ids = rows => rows.map(r => r.id);
  // الحسابات اللي عندها شاشة معيّنة (مش مدير المنظومة، باش ما يتزحمش)
  const byPage = page => ids(db.prepare("SELECT id FROM users WHERE active=1 AND admin=0 AND pages LIKE ? AND pages NOT LIKE '%\"*\"%'").all('%"' + page + '"%'));
  // التمريض: حسابات الأقسام اللي عندها محطة التمريض + موظفات التمريض (تطبيق الممرضة على الموبايل)
  const nurses = () => [...new Set([...byPage('nursing.html'), ...byPage('nurseapp.html'), ...ids(db.prepare("SELECT id FROM users WHERE active=1 AND staff_id IS NOT NULL AND staff_id<>''").all().filter(r => { const u = db.prepare('SELECT staff_id FROM users WHERE id=?').get(r.id); return ((HD.STAFF || []).find(s => s.id === u.staff_id) || {}).role === 'nurse'; }))])];
  // حسابات قسم معيّن (لتسلسل الشغل بين الأقسام)
  const byUnit = unit => ids(db.prepare('SELECT id FROM users WHERE active=1 AND admin=0 AND unit=?').all(unit));
  const patient = mrn => ids(db.prepare('SELECT id FROM users WHERE active=1 AND patient_mrn=?').all(String(mrn || '')));
  function doctor(docId) {
    if (!docId) return []; const D = (HD.DOCTORS || []).find(d => d.id === docId) || {}, sid = D.staff || ((HD.STAFF || []).find(s => s.doc === docId) || {}).id || '#';
    return ids(db.prepare("SELECT id FROM users WHERE active=1 AND (doctor_id=? OR (staff_id IS NOT NULL AND staff_id<>'' AND staff_id=?))").all(docId, sid));
  }
  const docName = id => { const D = (HD.DOCTORS || []).find(d => d.id === id); return D ? (D.full || D.name) : 'الطبيب'; };
  const testName = id => { const t = HD.test && HD.test(id); return (t && t.name) || id; };
  const pname = mrn => { const g = ((kv && kv('guests')) || {})[mrn] || (HD.PATIENTS || []).find(p => p.mrn === mrn); return (g && g.name) || ('ملف ' + mrn); };
  const hm = t => { const x = new Date(t); return String(x.getHours()).padStart(2, '0') + ':' + String(x.getMinutes()).padStart(2, '0'); };
  const send = (users, title, body, url, tag) => { if (users.length) PUSH.toUsers(users, { title, body, url, tag }); };

  /* بعد كل تغيير يوصل السيرفر: ops اللي اتطبقت، وprev = القيم قبل التغيير */
  function onChange(ops, prev) {
    for (const o of ops) {
      if (o.op !== 'put' || !o.v || typeof o.v !== 'object') continue;
      const v = o.v, p = prev.get(o.c + '|' + o.id) || null;
      try {
        if (o.c === 'orders') {
          if (v.status === 'ready' && v.result && (!p || p.status !== 'ready') && once('res:' + o.id)) {
            const bad = v.result.flag === 'high' || v.result.flag === 'low', nm = testName(v.test);
            send(patient(v.mrn), '🧪 نتيجتك جاهزة', nm + ' — افتح التطبيق وشوفها في «نتائجي»', '/patient.html', 'res-' + o.id);
            send(doctor(v.doctor), (bad ? '⚠️ نتيجة غير طبيعية — ' : '🧪 نتيجة جاهزة — ') + pname(v.mrn), nm + ': ' + String(v.result.text || '').slice(0, 120), '/doc.html', 'res-' + o.id);
          }
          if (!p && once('urg:' + o.id)) send(byPage(v.kind === 'rad' ? 'pacs.html' : 'lab.html'), (v.urgent ? '🚨 طلب عاجل — ' : v.kind === 'rad' ? '🩻 طلب أشعة — ' : '🧪 طلب تحليل — ') + pname(v.mrn), testName(v.test) + (v.doctor ? ' • ' + docName(v.doctor) : ''), v.kind === 'rad' ? '/pacs.html' : '/lab.html', 'urg-' + o.id);
        }
        // مبلغ جديد على مريض ← الخزينة • الخزينة حصّلت ← القسم اللي بعده
        if (o.c === 'invoices') {
          const items = v.items || [], had = p ? (p.items || []).length : 0, sum = L => L.reduce((s, x) => s + (+x.amt || 0), 0);
          if (v.status === 'open' && items.length > had && once('inv:' + o.id + ':' + items.length)) send(byUnit('treasury'), '💵 مبلغ جديد للتحصيل — ' + pname(v.mrn), items.slice(had).map(x => x.name).join('، ') + ' • الإجمالي ' + sum(items) + ' د.ل قبل التأمين', '/billing.html', 'inv-' + o.id);
          if (v.status === 'paid' && (!p || p.status !== 'paid') && once('paid:' + o.id)) {
            const NEXT = { visit: ['opd', '🩺 دفع الكشف، ينتظر القياسات — ', '/triage.html'], lab: ['lab', '✅ دفع التحليل — ', '/lab.html'], rad: ['rad', '✅ دفع الأشعة — ', '/pacs.html'], pharmacy: ['pharm', '✅ دفع الدواء — ', '/pharmacy.html'] };
            for (const k of new Set(items.map(x => x.kind))) { const n = NEXT[k]; if (n) send(byUnit(n[0]), n[1] + pname(v.mrn), items.filter(x => x.kind === k).map(x => x.name).join('، '), n[2], 'paid-' + o.id + '-' + k); }
          }
        }
        if (o.c === 'rounds' && !p && v.orders && once('rnd:' + o.id)) send(nurses(), '🩺 أمر طبيب — ' + pname(v.mrn), v.orders.slice(0, 120), '/nurseapp.html', 'rnd-' + o.id);
        if (o.c === 'admreq' && v.doctor && v.status === 'cancel' && (!p || p.status !== 'cancel') && once('rep:' + o.id + v.status)) send(doctor(v.doctor), '❌ رد الإيواء — ' + pname(v.mrn), v.cancelWhy || 'رُفض الطلب', '/doc.html', 'rep-' + o.id);
        if (o.c === 'admreq' && v.doctor && v.admDoctor && ((v.status === 'done' && (!p || p.status !== 'done')) || (v.recommend && (!p || !p.recommend))) && once('rep2:' + o.id + v.status + (v.recommend || ''))) send(doctor(v.doctor), v.recommend && v.status !== 'done' ? '🛏️ الإيواء يوصي بتنويم — ' + pname(v.mrn) : v.admBed ? '🛏️ تنوّم مريضك — ' + pname(v.mrn) : '↩️ انتهت مراجعة الإيواء — ' + pname(v.mrn), v.reviewResult || (v.admBed ? 'سرير ' + v.admBed : ''), '/doc.html', 'rep2-' + o.id);
        if (o.c === 'admreq' && v.status === 'new' && !p && once('sug:' + o.id)) { const Dd = (HD.DOCTORS || []).find(x => x.id === v.doctor) || {}, m = (kv && kv('admmap')) || {}; if (m[Dd.dept]) send(doctor(m[Dd.dept]), '🛏️ تحويل جديد لإيوائك — ' + pname(v.mrn), v.note || '', '/doc.html', 'sug-' + o.id); }
        if (o.c === 'admreq' && v.admDoctor && (v.status === 'review' || v.status === 'done') && once('admdoc:' + o.id + v.status)) send(doctor(v.admDoctor), (v.status === 'review' ? '🩺 مراجعة إيواء — ' : '🛏️ مريض إيواء جديد — ') + pname(v.mrn), (v.note || '') + (v.admBed ? ' • سرير ' + v.admBed : ''), '/doc.html', 'admdoc-' + o.id);
        if ((o.c === 'admreq' || o.c === 'surgreq') && !p && v.status === 'new' && once(o.c + ':' + o.id)) { const or = o.c === 'surgreq'; send(byUnit(or ? 'or' : 'inpatient'), (or ? '🔪 طلب عملية — ' : '🛏️ طلب تنويم — ') + pname(v.mrn), (v.urgent ? 'عاجل • ' : '') + (v.note || ''), or ? '/surgery.html' : '/wards.html', o.c + '-' + o.id); }
        // أي شي يطلبه المريض من تابلت الغرفة ← التمريض
        if (o.c === 'nurse' && !p && v.status === 'new' && once('nc:' + o.id)) {
          const T = { call: '🔔 نداء من الغرفة', pain: '😣 مريض عنده ألم', help: '🙋 يحتاج مساعدة', urgent: '🚨 عاجل من الغرفة', meal: '🍽️ طلب أكل', water: '🛎️ طلب من الغرفة', visit: '🪪 تصريح زيارة' };
          send(nurses(), (T[v.type] || '🔔 طلب من الغرفة') + ' — ' + ((HD.bedLabel && v.bed) ? HD.bedLabel(v.bed) : 'غرفة'), (v.mrn ? pname(v.mrn) : '') + (v.note ? ' • ' + v.note : ''), '/nurseapp.html', 'nc-' + o.id);
        }
        // طلب أدوية من غرفة ← الصيدلية • الصيدلية جهّزت أو اعتذرت ← الممرض اللي طلب
        if (o.c === 'drugreq') {
          const bl = (HD.bedLabel && v.bed) ? HD.bedLabel(v.bed) : 'غرفة', items = (v.items || []).map(i => i.drug + ' ×' + i.qty).slice(0, 4).join('، ');
          if (!p && v.status === 'new' && once('dr:' + o.id)) send(byPage('pharmacy.html'), (v.urgent ? '🚨 طلب أدوية عاجل — ' : '💊 طلب أدوية للغرفة — ') + bl, items + ' • ' + (v.by || 'التمريض'), '/pharmacy.html', 'dr-' + o.id);
          const back = () => { const u = v.byUnit ? byUnit(v.byUnit) : []; return u.length ? u : nurses(); };
          if (v.status === 'ready' && p && p.status !== 'ready' && once('drr:' + o.id)) send(back(), '✅ أدويتك جاهزة — ' + bl, 'استلمها من الصيدلية وأكّد التسليم' + (v.readyNote ? ' • ' + v.readyNote : ''), '/nurseapp.html', 'drr-' + o.id);
          if (v.status === 'rejected' && p && p.status !== 'rejected' && once('drx:' + o.id)) send(back(), '⚠️ الصيدلية اعتذرت — ' + bl, v.rejectWhy || '', '/nurseapp.html', 'drx-' + o.id);
        }
        // التمريض سجّل القياسات ← الطبيب
        if (o.c === 'bookings' && v.vitals && !(p && p.vitals) && once('vit:' + o.id)) { const t = '👨‍⚕️ جاهز للكشف — ' + pname(v.mrn), body = 'القياسات تسجلت' + (v.ticket ? ' • رقم ' + v.ticket : '') + ' • ' + docName(v.doctor); send(byUnit('opd'), t, body, '/clinic.html', 'vit-' + o.id); send(doctor(v.doctor), t, body, '/doc.html', 'vit-' + o.id); }
        if (o.c === 'rx') {
          if (!p && v.source !== 'pharmacy' && once('rx:' + o.id)) send(byPage('pharmacy.html'), '💊 وصفة جديدة — ' + pname(v.mrn), (v.items || []).map(i => i.drug).slice(0, 4).join('، ') + (v.doctor ? ' • ' + docName(v.doctor) : ''), '/pharmacy.html', 'rx-' + o.id);
          if (v.status === 'ready' && p && p.status !== 'ready' && once('rxr:' + o.id)) send(patient(v.mrn), '💊 دواك جاهز', 'تقدر تستلمه من صيدلية المستشفى', '/patient.html', 'rxr-' + o.id);
        }
        if (o.c === 'er' && !p && (+v.triage || 9) <= 2 && once('er:' + o.id)) send(byPage('er.html'), '🚑 حالة طارئة (فرز ' + v.triage + ')', (v.name || '') + (v.complaint ? ' — ' + v.complaint : ''), '/er.html', 'er-' + o.id);
        if (o.c === 'bookings' && !p && v.status === 'booked' && v.at > Date.now() + 36e5 && once('bk:' + o.id)) send(patient(v.mrn), '📅 تم حجز موعدك', docName(v.doctor) + ' — ' + new Date(v.at).toLocaleDateString('en-GB') + ' الساعة ' + hm(v.at), '/patient.html', 'bk-' + o.id);
      } catch (e) { console.error('notify', o.c, e.message); }
    }
  }
  /* تذكير قبل الموعد: كل ربع ساعة، المواعيد اللي بعد 18–30 ساعة */
  function reminders() {
    try {
      const now = Date.now();
      for (const r of db.prepare("SELECT id, v FROM items WHERE coll='bookings'").all()) {
        let v; try { v = JSON.parse(r.v); } catch (e) { continue; }
        if (!v || v.status !== 'booked' || !(v.at > now + 18 * 36e5 && v.at < now + 30 * 36e5)) continue;
        if (!patient(v.mrn).length || !once('rem:' + r.id)) continue;
        send(patient(v.mrn), '⏰ تذكير بموعدك بكرة', docName(v.doctor) + ' الساعة ' + hm(v.at) + ' — تعال قبل الموعد بربع ساعة', '/patient.html', 'rem-' + r.id);
      }
    } catch (e) { console.error('reminders', e.message); }
  }
  setInterval(reminders, 15 * 60000); setTimeout(reminders, 60000);
  const watch = new Set(['rounds', 'orders', 'rx', 'er', 'bookings', 'invoices', 'admreq', 'surgreq', 'drugreq', 'nurse']);
  return { onChange, reminders, watch };
};
