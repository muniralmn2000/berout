/* إشعارات الأحداث المهمة على الموبايل — السيرفر يلاحظ التغيير ويبعت لصاحبه
   المريض: نتيجة جاهزة، دواك جاهز، موعدك اتحجز، وتذكير قبل الموعد بيوم
   الطبيب: نتيجة مريضه جاهزة (وتنبيه لو القيمة مش طبيعية)
   الأقسام: وصفة جديدة للصيدلية، طلب عاجل للمختبر/الأشعة، حالة طارئة للطوارئ */
'use strict';
module.exports = function ({ db, PUSH, HD, itemOf, kv }) {
  db.exec('CREATE TABLE IF NOT EXISTS push_sent(k TEXT PRIMARY KEY, at INTEGER)');
  const once = k => { try { db.prepare('INSERT INTO push_sent(k,at) VALUES(?,?)').run(k, Date.now()); return true; } catch (e) { return false; } };
  const ids = rows => rows.map(r => r.id);
  // الحسابات اللي عندها شاشة معيّنة (مش مدير المنظومة، باش ما يتزحمش)
  const byPage = page => ids(db.prepare("SELECT id FROM users WHERE active=1 AND admin=0 AND pages LIKE ? AND pages NOT LIKE '%\"*\"%'").all('%"' + page + '"%'));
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
          if (!p && v.urgent && once('urg:' + o.id)) send(byPage(v.kind === 'rad' ? 'pacs.html' : 'lab.html'), '🚨 طلب عاجل — ' + pname(v.mrn), testName(v.test) + (v.doctor ? ' • ' + docName(v.doctor) : ''), v.kind === 'rad' ? '/pacs.html' : '/lab.html', 'urg-' + o.id);
        }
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
  const watch = new Set(['orders', 'rx', 'er', 'bookings']);
  return { onChange, reminders, watch };
};
