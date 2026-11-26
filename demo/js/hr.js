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
  const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  const monthName = () => MONTHS[new Date().getMonth()] + ' ' + new Date().getFullYear();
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
  /* سجل الشهر كامل = الأيام اللي فاتت + اليوم من البصمة الحقيقية */
  function month(S, d) {
    // الموظف المسجّل في الحضور بالموقع: سجله الحقيقي من السيرفر (تأخير، خروج مبكر، غياب، إضافي)
    const R = d.attReal && d.attReal.month === new Date().getFullYear() + '-' + (new Date().getMonth() + 1) && d.attReal.staff && d.attReal.staff[S.id];
    let days; const live = d.seeded === 'live'; // التشغيل الفعلي: ما فيش أيام محاكاة — بس البصمة الحقيقية واللي دخّلته شؤون العاملين
    if (R) days = R.days.filter(x => ['in', 'late', 'absent', 'extra', 'notyet-late'].includes(x.st)).map(x => ({ t: x.t, st: x.st === 'extra' ? 'in' : x.st === 'notyet-late' ? 'none' : x.st, late: x.late || 0, out: x.out, early: x.early || 0, real: true }));
    else {
      days = live ? [] : pastDays().map(t => Object.assign({ t }, dayStatus(S, t)));
      const a = d.att[S.id], today = { t: Date.now() };
      if (a && a.day === AB.todayKey()) Object.assign(today, a.status === 'leave' ? { st: 'leave', why: a.why } : a.status === 'absent' ? { st: 'absent' } : { st: a.late ? 'late' : 'in', late: a.late || 0, out: a.out }); else today.st = 'none';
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
      lateMin: days.reduce((s, x) => s + (x.st === 'late' ? Math.max(0, x.late - RULES.grace) : 0), 0),
      lateDays: days.filter(x => x.st === 'late').length,
      nights: R ? R.nights || 0 : live ? 0 : rot ? 4 + (i % 5) : 0,
      ot: R ? Math.round(R.otMin / 60) : live ? 0 : rot ? 6 + (i * 3) % 14 : i % 6 === 0 ? 4 : 0,
      earlyMin: R ? R.earlyMin || 0 : 0,
      real: !!R,
    };
  }
  /* حساب الراتب بالتفصيل — كل بند معاه شرح */
  function pay(S, d) {
    const M = month(S, d), R = RULES, P = d.payroll || {}, dayRate = S.base / R.days, hourRate = dayRate / R.hours;
    const earn = [['الراتب الأساسي', S.base, ''], ['بدل سكن', Math.round(S.base * R.housing), '10% من الأساسي'], ['بدل مواصلات', R.transport, '']];
    if (S.risk) earn.push(['بدل خطر وعدوى', S.risk, S.role === 'doctor' ? 'طبيب' : S.dept]);
    if (M.nights) earn.push(['ورديات ليلية', M.nights * R.night, `${M.nights} ليالي × ${R.night}`]);
    if (M.ot) earn.push(['ساعات إضافية', Math.round(M.ot * hourRate * R.otRate), `${M.ot} ساعة × ${hourRate.toFixed(1)} × 1.5`]);
    if (P.bonus && P.bonus[S.id]) earn.push(['مكافأة', P.bonus[S.id], 'تقدير الأداء']);
    const gross = earn.reduce((s, x) => s + x[1], 0);
    const ded = [];
    if (M.absent) ded.push(['غياب بدون عذر', Math.round(M.absent * dayRate), `${M.absent} ${M.absent === 1 ? 'يوم' : 'أيام'} × ${Math.round(dayRate)} د.ل`]);
    if (M.lateMin) ded.push(['تأخير', Math.round(M.lateMin * hourRate / 60), `${M.lateMin} دقيقة بعد السماح`]);
    if (M.earlyMin) ded.push(['خروج مبكر', Math.round(M.earlyMin * hourRate / 60), `${M.earlyMin} دقيقة قبل نهاية الوردية`]);
    ded.push(['الضمان الاجتماعي', Math.round(S.base * R.social), '3.75%']);
    const taxable = gross - Math.round(S.base * R.social) - R.taxFree;
    if (taxable > 0) ded.push(['ضريبة الدخل', Math.round(taxable * R.tax), '5% فوق الإعفاء']);
    if (P.adv && P.adv[S.id]) ded.push(['قسط سلفة', P.adv[S.id], 'سلفة شخصية']);
    const dsum = ded.reduce((s, x) => s + x[1], 0);
    return { S, M, earn, ded, gross, dsum, net: gross - dsum, dayRate };
  }
  const payAll = d => HD.STAFF.map(S => pay(S, d));
  window.HR = { RULES, MONTHS, monthName, pastDays, month, pay, payAll };
})();
