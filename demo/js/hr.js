/* محرك الموظفين: سجل الحضور للشهر + حساب الراتب من الحضور
   نفس الحساب يطلع في شاشة الحضور والرواتب والقسيمة PDF والتقارير — باش الأرقام ديما متطابقة */
(function () {
  'use strict';
  const DAY = 864e5;
  const RULES = {
    days: 26,            // أيام العمل في الشهر لحساب أجر اليوم
    hours: 7,            // ساعات اليوم
    grace: 10,           // دقايق سماح قبل ما يتحسب تأخير
    housing: .10,        // بدل سكن من الأساسي
    transport: 150,      // بدل مواصلات ثابت
    night: 40,           // لكل وردية ليلية
    otRate: 1.5,         // الساعة الإضافية = 1.5 من أجر الساعة
    social: .0375,       // الضمان الاجتماعي (حصة الموظف)
    taxFree: 1000,       // الإعفاء الشهري من ضريبة الدخل
    tax: .05,            // ضريبة الدخل على ما فوق الإعفاء
  };
  /* إعدادات الرواتب من الشاشة (d.payrules) — اللي ما اتحددش ياخذ القيمة الافتراضية فوق */
  const rules = d => { const P = (d && d.payrules) || {}, R = Object.assign({}, RULES); for (const k of Object.keys(RULES)) if (P[k] !== undefined && P[k] !== '' && isFinite(+P[k])) R[k] = +P[k]; return R; };
  const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  const monthName = () => MONTHS[new Date().getMonth()] + ' ' + new Date().getFullYear();
  /* مفتاح الشهر '2026-12' (نفس شاشة الرواتب) — والفرق بين شهرين */
  const mkey = (t = Date.now()) => { const x = new Date(t); return x.getFullYear() + '-' + (x.getMonth() + 1); };
  const mnum = k => { const [y, m] = String(k).split('-').map(Number); return y * 12 + (m - 1); };
  const mlabel = k => { const [y, m] = String(k).split('-').map(Number); return MONTHS[m - 1] + ' ' + y; };
  /* قسط السلفة في شهر معيّن: السلفة تتقسم على عدد الأشهر، وآخر قسط ياخذ الباقي */
  function loanInst(L, k) {
    const n = Math.max(1, +L.months || 1), i = mnum(k) - mnum(L.start), amt = +L.amount || 0, inst = Math.ceil(amt / n);
    if (i < 0 || i >= n || (L.stop && mnum(k) >= mnum(L.stop))) return null;
    return { i, n, amt: i === n - 1 ? Math.max(0, amt - inst * (n - 1)) : inst };
  }
  // الباقي من السلفة بعد أقساط الأشهر اللي فاتت لين الشهر k (محسوب)
  function loanLeft(L, k = mkey()) { let paid = 0; for (let m = mnum(L.start); m <= mnum(k); m++) { const q = loanInst(L, Math.floor(m / 12) + '-' + (m % 12 + 1)); if (q) paid += q.amt; } return Math.max(0, (+L.amount || 0) - paid); }
  /* أيام العمل اللي فاتت هذا الشهر (بدون الجمعة) */
  function pastDays() {
    const out = [], t = new Date(); t.setHours(12, 0, 0, 0);
    for (let x = new Date(t.getFullYear(), t.getMonth(), 1, 12); x < t; x = new Date(x.getTime() + DAY)) if (x.getDay() !== 5) out.push(x.getTime());
    return out;
  }
  const idx = S => +String(S.id).slice(1) || 0;
  /* حالة كل يوم فات: ثابتة لكل موظف (نفس الأرقام كل مرة تفتح) */
  function dayStatus(S, t) {
    const i = idx(S), day = new Date(t).getDate(); let r = (i * 7919 + day * 104729) % 233280; const rnd = () => (r = (r * 9301 + 49297) % 233280) / 233280;
    if (i === 42) return { st: 'leave', why: 'إجازة أمومة' };                               // موظفة في إجازة أمومة طول الشهر
    if (i === 18 && day >= new Date().getDate() - 3) return { st: 'leave', why: 'إجازة سنوية' };
    const absentDays = { 10: [4], 23: [6, 11], 29: [3], 33: [9], 48: [5, 12], 53: [2], 57: [10] }[i] || [];
    if (absentDays.includes(day)) return { st: 'absent' };
    const x = rnd(); if (x < .13) return { st: 'late', late: Math.round(12 + rnd() * 35) };
    return { st: 'in', late: 0 };
  }
  /* الإجازات المعتمدة من شؤون العاملين (السيرفر يحطها في attReal.leaves: { E012: [{ id, from:'2026-11-20', to:'2026-11-25', why, paid }] }) */
  const ymd = t => { const x = new Date(t); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
  function leaveOn(d, id, t) {
    const L = d.attReal && d.attReal.leaves && d.attReal.leaves[id]; if (!Array.isArray(L)) return null;
    const k = ymd(t); return L.find(x => x && x.from <= k && k <= x.to) || null;
  }
  /* سجل الشهر كامل = الأيام اللي فاتت + اليوم من البصمة الحقيقية
     التشغيل الفعلي (seeded = live): بيانات حقيقية بس — اليوم اللي ما فيهش بصمة ولا إجازة يطلع 'nodata' (ناقص) وما يتخصمش وحده؛
     شؤون العاملين تقدر تسجله غياب بإيدها من شاشة الرواتب (payroll.adj) */
  function month(S, d) {
    const live = d.seeded === 'live', t0 = new Date(); t0.setHours(0, 0, 0, 0);
    // سجله الحقيقي من السيرفر (الحضور بالموقع + أجهزة البصمة): تأخير، خروج مبكر، غياب، إضافي، إجازة
    const R = d.attReal && d.attReal.month === new Date().getFullYear() + '-' + (new Date().getMonth() + 1) && d.attReal.staff && d.attReal.staff[S.id];
    let days;
    if (R) {
      // التشغيل الفعلي: الغياب اللي يحسبه السيرفر وحده (ما سجلش في ورديته) يطلع 'nodata' — الخصم بس لو شؤون العاملين سجلته غياب
      days = R.days.filter(x => ['in', 'late', 'absent', 'extra', 'notyet-late', 'leave', 'nodata'].includes(x.st) || (live && x.st === 'none' && x.t < t0.getTime() && x.scheduled !== false))
        .map(x => ({ t: x.t, st: x.st === 'extra' ? 'in' : x.st === 'notyet-late' ? 'none' : x.st === 'none' || (live && x.st === 'absent') ? 'nodata' : x.st, late: x.late || 0, out: x.out, early: x.early || 0, why: x.why, paid: x.paid !== false, real: true }));
      const a = (d.att || {})[S.id];
      if (live && a && a.day === AB.todayKey() && a.status === 'absent') { // غياب اليوم مسجل بالإيد من شاشة الحضور
        const x = days.find(y => AB.todayKey(y.t) === a.day); if (x) { if (x.st !== 'in' && x.st !== 'late') x.st = 'absent'; } else days.push({ t: Date.now(), st: 'absent', late: 0 });
      }
    } else {
      days = pastDays().map(t => { const lv = leaveOn(d, S.id, t); return lv ? { t, st: 'leave', why: lv.why, paid: lv.paid !== false } : live ? { t, st: 'nodata' } : Object.assign({ t }, dayStatus(S, t)); });
      const a = (d.att || {})[S.id], today = { t: Date.now() }, lv = leaveOn(d, S.id, today.t);
      if (a && a.day === AB.todayKey()) Object.assign(today, a.status === 'leave' ? { st: 'leave', why: a.why } : a.status === 'absent' ? { st: 'absent' } : { st: a.late ? 'late' : 'in', late: a.late || 0, out: a.out });
      else if (lv) Object.assign(today, { st: 'leave', why: lv.why, paid: lv.paid !== false }); else today.st = 'none';
      days.push(today);
    }
    const adj = ((d.payroll || {}).adj || {})[S.id] || {};
    (adj.absent || []).forEach(t => { const x = days.find(y => AB.todayKey(y.t) === AB.todayKey(t)); if (x) { x.st = 'absent'; x.manual = true; } });
    (adj.excuse || []).forEach(t => { const x = days.find(y => AB.todayKey(y.t) === AB.todayKey(t)); if (x && x.st === 'absent') { x.st = 'excused'; x.manual = true; } });
    const i = idx(S), rot = S.shift === 'تناوب';
    return {
      days,
      present: days.filter(x => x.st === 'in' || x.st === 'late').length,
      absent: days.filter(x => x.st === 'absent').length,
      excused: days.filter(x => x.st === 'excused').length,
      leave: days.filter(x => x.st === 'leave').length,
      unpaid: days.filter(x => x.st === 'leave' && x.paid === false).length, // إجازة بدون راتب — تنخصم
      nodata: days.filter(x => x.st === 'nodata').length, // أيام ما فيهاش أي تسجيل — ما تتخصمش وحدها
      lateMin: days.reduce((s, x) => s + (x.st === 'late' ? Math.max(0, x.late - rules(d).grace) : 0), 0),
      lateDays: days.filter(x => x.st === 'late').length,
      // التشغيل الفعلي: الليالي والإضافي من السجل الحقيقي بس
      nights: live ? (R ? R.nights || 0 : 0) : rot ? 4 + (i % 5) : 0,
      ot: R ? Math.round((R.otMin || 0) / 60) : live ? 0 : rot ? 6 + (i * 3) % 14 : i % 6 === 0 ? 4 : 0,
      earlyMin: R ? R.earlyMin || 0 : 0,
      real: !!R,
    };
  }
  /* حساب الراتب بالتفصيل — كل بند معاه شرح */
  function pay(S, d) {
    const M = month(S, d), R = rules(d), P = d.payroll || {}, dayRate = S.base / R.days, hourRate = dayRate / R.hours;
    const earn = [['الراتب الأساسي', S.base, ''], ['بدل سكن', Math.round(S.base * R.housing), Math.round(R.housing * 1000) / 10 + '% من الأساسي'], ['بدل مواصلات', R.transport, '']].filter(x => x[1] || x[0] === 'الراتب الأساسي');
    if (S.risk) earn.push(['بدل خطر وعدوى', S.risk, S.role === 'doctor' ? 'طبيب' : S.dept]);
    if (M.nights) earn.push(['ورديات ليلية', M.nights * R.night, `${M.nights} ليالي × ${R.night}`]);
    // الساعات الإضافية: في التشغيل الفعلي ما تتدفعش لين المسؤول يعتمدها (payroll.otOk) — وممكن يعتمد أقل من المحسوب
    const otA = (P.otOk || {})[S.id], otH = d.seeded === 'live' ? (otA == null ? 0 : +otA) : (otA == null ? M.ot : +otA); M.otPending = d.seeded === 'live' && otA == null ? M.ot : 0; M.otApproved = otH;
    if (otH) earn.push(['ساعات إضافية', Math.round(otH * hourRate * R.otRate), `${otH} ساعة × ${hourRate.toFixed(1)} × ${R.otRate}${otA != null && +otA !== M.ot ? ' (معتمد من ' + M.ot + ')' : ''}`]);
    if (P.bonus && P.bonus[S.id]) earn.push(['مكافأة', P.bonus[S.id], 'تقدير الأداء']);
    // نسبة الطبيب من الكشوفات المدفوعة الشهر هذا (تتحسب من شاشة الرواتب: «نسب الأطباء»)
    if (P.docShare && P.docShareMonth === mkey() && P.docShare[S.id]) { const q = P.docShare[S.id]; earn.push(['نسبة الكشوفات', q.amt, `${q.n} كشف — ${q.pct}% من ${q.rev} د.ل`]); }
    // البنود الإضافية: للشهر هذا (payx['2026-12']) أو كل شهر (payx.rec)
    const K = mkey(), X = d.payx || {}, items = [].concat(((X[K] || {})[S.id]) || [], ((X.rec || {})[S.id]) || []);
    items.filter(x => x.kind === 'earn' && +x.amt > 0).forEach(x => earn.push([x.name || 'مكافأة', +x.amt, [x.note, x.every ? 'كل شهر' : ''].filter(Boolean).join(' • ')]));
    const gross = earn.reduce((s, x) => s + x[1], 0);
    const ded = [];
    if (M.absent) ded.push(['غياب بدون عذر', Math.round(M.absent * dayRate), `${M.absent} ${M.absent === 1 ? 'يوم' : 'أيام'} × ${Math.round(dayRate)} د.ل`]);
    if (M.lateMin) ded.push(['تأخير', Math.round(M.lateMin * hourRate / 60), `${M.lateMin} دقيقة بعد السماح`]);
    if (M.unpaid) ded.push(['إجازة بدون راتب', Math.round(M.unpaid * dayRate), `${M.unpaid} ${M.unpaid === 1 ? 'يوم' : 'أيام'} × ${Math.round(dayRate)} د.ل`]);
    if (M.earlyMin) ded.push(['خروج مبكر', Math.round(M.earlyMin * hourRate / 60), `${M.earlyMin} دقيقة قبل نهاية الوردية`]);
    if (R.social) ded.push(['الضمان الاجتماعي', Math.round(S.base * R.social), Math.round(R.social * 10000) / 100 + '%']);
    const taxable = gross - Math.round(S.base * R.social) - R.taxFree;
    if (taxable > 0 && R.tax) ded.push(['ضريبة الدخل', Math.round(taxable * R.tax), Math.round(R.tax * 1000) / 10 + '% فوق ' + R.taxFree + ' د.ل']);
    if (P.adv && P.adv[S.id]) ded.push(['قسط سلفة', P.adv[S.id], 'سلفة شخصية']);
    ((d.loans || {})[S.id] || []).forEach(L => { const q = loanInst(L, K); if (q && q.amt > 0) ded.push(['قسط سلفة', q.amt, `القسط ${q.i + 1} من ${q.n} — سلفة ${L.amount} د.ل`]); });
    items.filter(x => x.kind === 'ded' && +x.amt > 0).forEach(x => ded.push([x.name || 'خصم', +x.amt, [x.note, x.every ? 'كل شهر' : ''].filter(Boolean).join(' • ')]));
    const dsum = ded.reduce((s, x) => s + x[1], 0);
    return { S, M, earn, ded, gross, dsum, net: gross - dsum, dayRate };
  }
  const payAll = d => HD.STAFF.map(S => pay(S, d));
  window.HR = { RULES, rules, MONTHS, monthName, mkey, mnum, mlabel, loanInst, loanLeft, pastDays, month, pay, payAll, leaveOn };
})();
