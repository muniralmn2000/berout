/* الهيكل التنظيمي والإداري لمستشفى بيروت — حسب الرسالة م.ب 1240-2026 (18/11/2026)
   كل وحدة مربوطة بشاشتها في المنظومة، ومعاها مؤشر حي ودور الصلاحيات */
(function () {
  'use strict';
  const today = t => AB.todayKey(t) === AB.todayKey();
  // [الرمز، الاسم، الأيقونة، الشاشة، الوصف، الدور في الصلاحيات، المؤشر الحي]
  const ORG = [
    { id: 'gm', name: 'الإدارة العامة', ic: 'crown', c: '#0a1f44', units: [
      ['director', 'مكتب المدير العام', 'crown', 'director.html', 'الاعتمادات والقرارات ولوحة مؤشرات المستشفى كاملة', 'admin', d => `${d.approvals.filter(a => a.status === 'new').length} اعتمادات تنتظر`],
      ['secretary', 'مكتب السكرتارية', 'mail', 'director.html?t=sec', 'الصادر والوارد بالرقم الإشاري، المواعيد، والاجتماعات', 'admin', d => `${d.corr.filter(c => today(c.at)).length + AB.pad(6)} معاملة اليوم`],
      ['media', 'قسم الإعلام', 'megaphone', 'director.html?t=media', 'الإعلانات، صفحات التواصل، حملات التوعية، ورضا المرضى', 'admin', d => `${d.posts.filter(p => p.status === 'sched').length} منشورات مجدولة`],
    ] },
    { id: 'adm', name: 'إدارة شؤون الموظفين (الشؤون الإدارية)', ic: 'users', c: '#173d7d', units: [
      ['staff', 'شؤون العاملين', 'users', 'hr.html', 'ملفات الموظفين، الحضور بالبصمة، الإجازات، والرخص', 'admin', d => `${HD.STAFF.filter(S => d.att[S.id] && ['in', 'late', 'out'].includes(d.att[S.id].status)).length}/${HD.STAFF.length} حاضرين`],
      ['reception', 'قسم الاستقبال وموظفو الاستقبال', 'concierge-bell', 'reception.html', 'التسجيل، الحجوزات، تسجيل الوصول، والكشك', 'recep', d => `${d.bookings.filter(b => today(b.at)).length} حجز اليوم`],
      ['security', 'موظفو الأمن', 'shield', 'security.html', 'البوابات، الكاميرات، الحوادث الأمنية، وأكواد الطوارئ', 'support', d => `${d.gate.filter(g => today(g.at)).length + AB.pad(140)} حركة على البوابات`],
      ['visitors', 'موظفو مكتب الزوار', 'id-card', 'security.html?t=vis', 'تصاريح الزوار والمرافقين بالـ QR وأوقات الزيارة', 'recep', d => `${d.visitors.filter(v => !v.out).length} زائر داخل المستشفى`],
      ['it', 'تقنية المعلومات', 'monitor-cog', 'support.html', 'الدعم الفني، الأجهزة، الشبكة، والنسخ الاحتياطي', 'support', d => `${d.tix.filter(t => t.dept === 'it' && t.status !== 'done').length} بلاغات مفتوحة`],
      ['maint', 'قسم الصيانة (مرافق وتجهيزات)', 'wrench', 'support.html?t=maint', 'صيانة المرافق والتكييف والكهرباء والتجهيزات', 'support', d => `${d.tix.filter(t => t.dept === 'maint' && t.status !== 'done').length} أوامر عمل`],
    ] },
    { id: 'fin', name: 'الإدارة المالية', ic: 'landmark', c: '#1d5fb4', units: [
      ['treasury', 'الخزينة الرئيسية — المقبوضات والمدفوعات', 'vault', 'finance.html', 'خزينة المقبوضات وخزينة المدفوعات وإقفال اليوم', 'cash', d => `رصيد ${Math.round(cashBal(d)).toLocaleString('en-US')} د.ل`],
      ['accounts', 'قسم الحسابات (الرئيس والموظفين)', 'calculator', 'finance.html?t=acc', 'دليل الحسابات، ميزان المراجعة، وقائمة الدخل', 'cash', d => `${d.je.filter(j => new Date(j.at).getMonth() === new Date().getMonth()).length} قيد هذا الشهر`],
      ['journal', 'تدوين القيود اليومية', 'book-open', 'finance.html?t=je', 'كل عملية تولّد قيدها وحدها (مدين ودائن)', 'cash', d => `${d.je.filter(j => today(j.at)).length} قيد اليوم`],
      ['corp', 'تسجيل ومتابعة فواتير الشركات', 'building-2', 'insurance.html', 'فواتير شركات التأمين والجهات المتعاقدة والمطالبات', 'cash', d => `${d.invoices.filter(i => i.insurer !== 'cash').length} فاتورة شركات`],
      ['bank', 'العمليات المصرفية ومراجعة المصارف', 'landmark', 'finance.html?t=bank', 'مطابقة كشف المصرف مع الإيرادات والمصروفات', 'cash', d => `${d.bank.filter(b => !b.match).length} حركة غير مطابقة`],
      ['diff', 'متابعة الفروقات المالية مع الخزينة', 'scale', 'finance.html?t=diff', 'أي فرق بين الخزينة والحسابات يطلع ويتعالج', 'cash', d => `${d.diffs.filter(x => x.status !== 'closed').length} فروقات مفتوحة`],
    ] },
    { id: 'med', name: 'الإدارة الطبية', ic: 'stethoscope', c: '#0e7c66', units: [
      ['stores', 'المشتريات ومخازن الأدوية (الرئيسي والفرعية)', 'warehouse', 'stores.html', 'المخزن الرئيسي والمخازن الفرعية داخل المستشفى وأوامر الشراء', 'pharm', d => `${d.reqs.filter(r => r.status !== 'done').length} طلبات صرف`],
      ['or', 'قسم العمليات', 'scissors', 'surgery.html', 'جدول الغرف، قائمة السلامة الجراحية، وشاشة الأهل', 'doctor', d => ((d['ls:hosp.or.' + AB.todayKey()] || []).filter(o => !o.off).length) + ' عمليات اليوم'],
      ['nursing', 'الإشراف التمريضي (رئيس هيئة التمريض)', 'heart-handshake', 'nursing.html', 'الورديات، نداءات المرضى، وجدول إعطاء الأدوية', 'nurse', d => `${d.nurse.filter(c => c.status !== 'done').length} نداءات مفتوحة`],
      ['medaff', 'مدير الشؤون الطبية', 'stethoscope', 'medaff.html', 'متابعة الأقسام الطبية، الطاقم الموجود، وملاحظات المرور', 'doctor', d => `${(d.rounds || []).filter(r => !r.done).length} ملاحظات مفتوحة`],
      ['supervisor', 'السوبرفايزر', 'clipboard-check', 'medaff.html', 'المرور على الأقسام وتسليم الوردية', 'nurse', d => `${(d.rounds || []).filter(r => !r.done && r.urgent).length} عاجلة`],
      ['archive', 'إدارة الأرشيف الطبي', 'archive', 'archive.html', 'الملف الطبي الموحد، طلبات الملفات، والأرشفة الرقمية', 'recep', d => `${d.arch.filter(a => a.status !== 'returned').length} ملفات معارة`],
      ['contract', 'قسم المتعاقدين', 'file-signature', 'contracts.html', 'الأطباء الزائرين والشركات المتعاقدة والنسب والتسويات', 'admin', d => `${d.contr.filter(c => (c.end ? Math.ceil((c.end - Date.now()) / 864e5) : c.days) <= 30).length} عقود تنتهي قريب`],
      ['inpatient', 'قسم الإيواء', 'bed-double', 'wards.html', 'الأسرّة، التنويم، التحويل، والخروج', 'nurse', d => { const b = HD.bedIds(); return Math.round(b.filter(x => d.beds[x] && d.beds[x].status === 'occ').length / b.length * 100) + '% إشغال'; }],
      ['cssd', 'قسم التعقيم', 'shield-plus', 'housekeeping.html', 'التعقيم المركزي لأطقم العمليات وتجهيز الأسرّة', 'support', () => 'دورة التعقيم شغالة'],
      ['icu', 'قسم العناية الفائقة العامة', 'heart-pulse', 'icu.html', 'مونيتور كل سرير لحظياً، الإنذارات، ونقاط الخطورة', 'doctor', d => `${HD.bedIds().filter(x => x.startsWith('icu') && d.beds[x] && d.beds[x].status === 'occ').length}/8 أسرّة`],
      ['ipc', 'وحدة مكافحة العدوى (Infection Control)', 'bug', 'infection.html', 'رصد العدوى، العزل، نظافة الأيدي، والمزارع', 'doctor', d => `${d.hai.filter(h => h.status !== 'closed').length} حالات تحت المتابعة`],
      ['lab', 'قسم المختبرات الطبية', 'flask-conical', 'lab.html', 'الطلبات والعينات والنتائج للطبيب والمريض', 'lab', d => `${d.orders.filter(o => o.kind === 'lab' && o.status !== 'ready').length} قيد التنفيذ`],
      ['rad', 'قسم الأشعة', 'scan', 'pacs.html', 'جدول الأشعة، عارض الصور PACS، والتقارير', 'lab', d => `${d.orders.filter(o => o.kind === 'rad' && o.status !== 'ready').length} تنتظر`],
      ['opd', 'قسم العيادات الخارجية', 'stethoscope', 'clinic.html', 'الطابور، الكشف، الوصفة الإلكترونية، وشاشة الانتظار', 'doctor', d => `${d.bookings.filter(b => b.status === 'waiting').length} في الانتظار`],
      ['pharm', 'قسم الصيدلية', 'pill', 'pharmacy.html', 'صرف الوصفات، المخزون، والصيدلة السريرية', 'pharm', d => `${d.rx.filter(r => r.status !== 'done' && r.status !== 'rejected').length} وصفات`],
      ['amb', 'قسم النقل والإسعاف', 'ambulance', 'dispatch.html', 'البلاغات وزر SOS والسيارات على الخريطة', 'er', d => `${d.sos.filter(s => !['arrived', 'cancel'].includes(s.status)).length} مهام شغالة`],
    ] },
  ];
  function ledger(d, acc, k) { const o = (d['ls:hosp.fin.open'] || {})[k] || 0; return d.je.reduce((s, j) => s + (j.dr === acc ? j.amt : 0) - (j.cr === acc ? j.amt : 0), o); }
  function cashBal(d) { if (d.seeded === 'live') return ledger(d, 'الخزينة الرئيسية', 'cash'); const inn = d.invoices.filter(i => i.status === 'paid' && today(i.paidAt || i.at)).reduce((s, i) => s + AB.invTotal(i), 0), out = d.payv.filter(p => p.status === 'paid' && today(p.at)).reduce((s, p) => s + p.amt, 0); return 25000 + inn - out; }
  const units = () => ORG.flatMap(g => g.units.map(u => ({ g, id: u[0], name: u[1], ic: u[2], href: u[3], desc: u[4], role: u[5], kpi: u[6] })));

  /* التقسيم المفصّل بالحرف كيف في الخطاب: كل قسم وبنوده المطلوبة، وكل بند بشاشته، ومع مين القسم مربوط */
  // القسم: { k: رمز الوحدة (للمؤشر الحي)، n: الاسم، ic، href، items: [[البند، الشاشة]]، sub: أقسام فرعية، links: [رموز الأقسام المربوطة] }
  const TREE = [
    { id: 'gm', no: '', name: 'الإدارة العامة', ic: 'crown', grad: 'linear-gradient(135deg,#0a1f44,#173d7d)', depts: [
      { k: 'director', n: 'مكتب المدير العام', ic: 'crown', href: 'director.html', items: [['الاعتمادات والتوقيع الإلكتروني', 'director.html'], ['لوحة مؤشرات المستشفى', 'ops.html'], ['التقارير والإحصائيات', 'reports.html']], links: ['secretary', 'treasury', 'stores', 'contract'] },
      { k: 'secretary', n: 'مكتب السكرتارية', ic: 'mail', href: 'director.html?t=sec', items: [['الصادر والوارد بالرقم الإشاري', 'director.html?t=sec'], ['توجيه المعاملات للإدارات', 'director.html?t=sec'], ['جدول الاجتماعات', 'director.html']], links: ['director', 'staff'] },
      { k: 'media', n: 'قسم الإعلام', ic: 'megaphone', href: 'director.html?t=media', items: [['منشورات صفحات المستشفى', 'director.html?t=media'], ['إعلانات شاشات الانتظار', 'director.html?t=media'], ['رضا المرضى والشكاوي', 'complaints.html']], links: ['director', 'reception'] },
    ] },
    { id: 'adm', no: '1', name: 'إدارة شؤون الموظفين', sub: '(إدارة الشؤون الإدارية)', ic: 'users', grad: 'linear-gradient(135deg,#102c5e,#2a6fc4)', depts: [
      { k: 'staff', n: 'موظفة شؤون العاملين', ic: 'users', href: 'hr.html', items: [['ملفات الموظفين والرخص', 'hr.html'], ['الحضور والبصمة', 'attendance.html'], ['المستخدمين والصلاحيات', 'users.html']], links: ['treasury', 'it'] },
      { k: 'reception', n: 'قسم الاستقبال وموظفو الاستقبال', ic: 'concierge-bell', href: 'reception.html', items: [['تسجيل المرضى وبطاقة QR', 'patients.html'], ['الحجوزات وتسجيل الوصول', 'reception.html'], ['كشك الدخول وشاشة الانتظار', 'kiosk.html']], links: ['opd', 'treasury', 'archive'] },
      { k: 'security', n: 'موظفو الأمن', ic: 'shield', href: 'security.html', items: [['البوابات والكاميرات', 'security.html'], ['أكواد الطوارئ', 'security.html'], ['الحوادث الأمنية', 'security.html']], links: ['visitors', 'director'] },
      { k: 'visitors', n: 'موظفو مكتب الزوار', ic: 'id-card', href: 'security.html?t=vis', items: [['تصاريح الزوار بالـ QR', 'security.html?t=vis'], ['المرافقين والمبيت', 'access.html'], ['أوقات الزيارة', 'security.html?t=vis']], links: ['security', 'inpatient'] },
      { k: 'it', n: 'تقنية المعلومات', ic: 'monitor-cog', href: 'support.html', items: [['بلاغات الدعم الفني', 'support.html'], ['الأجهزة والشبكة والنسخ الاحتياطي', 'support.html'], ['الصلاحيات وسجل العمليات', 'users.html']], links: ['staff', 'maint'] },
      { k: 'maint', n: 'قسم الصيانة', sub: '(صيانة مرافق وتجهيزات المستشفى)', ic: 'wrench', href: 'support.html?t=maint', items: [['أوامر عمل المرافق', 'support.html?t=maint'], ['التجهيزات والأجهزة الطبية', 'devices.html'], ['الصيانة الدورية', 'support.html?t=maint']], links: ['it', 'stores'] },
    ] },
    { id: 'fin', no: '2', name: 'الإدارة المالية', ic: 'landmark', grad: 'linear-gradient(135deg,#173d7d,#1d9bd5)', groups: [
      { n: 'القسم الأول: الخزينة الرئيسية', ic: 'vault', depts: [
        { k: 'treasury', n: 'خزينة المدفوعات', ic: 'arrow-up-from-line', href: 'finance.html', items: [['أذونات الصرف للموردين والمتعاقدين', 'finance.html'], ['إقفال الخزينة اليومي', 'finance.html']], links: ['stores', 'contract', 'journal'] },
        { k: 'treasury', n: 'خزينة المقبوضات', ic: 'arrow-down-to-line', href: 'billing.html', items: [['فواتير المرضى والتحصيل', 'billing.html'], ['الرواتب', 'payroll.html']], links: ['reception', 'opd', 'lab', 'pharm'] },
      ] },
      { n: 'القسم الثاني: الحسابات', ic: 'calculator', depts: [
        { k: 'accounts', n: 'رئيس قسم الحسابات', ic: 'stamp', href: 'finance.html?t=acc', items: [['ميزان المراجعة', 'finance.html?t=acc'], ['قائمة الدخل', 'accounting.html']], links: ['director'] },
        { k: 'accounts', n: 'موظف قسم الحسابات', ic: 'calculator', href: 'accounting.html', items: [['التقارير المالية اليومية', 'reports.html']], links: ['treasury'] },
        { k: 'journal', n: 'موظف تدوين القيود اليومية', ic: 'book-open', href: 'finance.html?t=je', items: [['دفتر اليومية (أوتوماتيك)', 'finance.html?t=je']], links: ['treasury', 'bank'] },
        { k: 'corp', n: 'موظف تسجيل ومتابعة فواتير الشركات', ic: 'building-2', href: 'insurance.html', items: [['مطالبات التأمين والجهات', 'insurance.html']], links: ['reception', 'treasury'] },
        { k: 'bank', n: 'موظف متابعة العمليات المصرفية', sub: 'ومراجعة المصارف والإيرادات والمصروفات والتأكد من صحة المستندات المالية', ic: 'landmark', href: 'finance.html?t=bank', items: [['مطابقة كشف المصرف', 'finance.html?t=bank']], links: ['journal', 'diff'] },
        { k: 'diff', n: 'متابعة أي فروقات مالية', sub: 'ومعالجتها بالتنسيق مع الخزينة', ic: 'scale', href: 'finance.html?t=diff', items: [['سجل الفروقات وقيود التسوية', 'finance.html?t=diff']], links: ['treasury', 'bank'] },
      ] },
    ] },
    { id: 'med', no: '3', name: 'الإدارة الطبية', ic: 'stethoscope', grad: 'linear-gradient(135deg,#0b5547,#14a37f)', depts: [
      { k: 'stores', n: 'قسم المشتريات ومخازن الأدوية', ic: 'warehouse', href: 'stores.html', items: [['قسم المشتريات', 'stores.html'], ['المخزن الرئيسي للأدوية', 'stores.html'], ['المخازن الفرعية داخل المستشفى', 'stores.html']], links: ['pharm', 'or', 'icu', 'treasury'] },
      { k: 'or', n: 'قسم العمليات', ic: 'scissors', href: 'surgery.html', items: [['جدول الغرف والسلامة الجراحية', 'surgery.html'], ['شاشة أهل المريض', 'surgery.html']], links: ['cssd', 'stores', 'icu'] },
      { k: 'nursing', n: 'قسم الإشراف التمريضي', sub: '(رئيس هيئة التمريض)', ic: 'heart-handshake', href: 'nursing.html', items: [['محطة التمريض والنداءات', 'nursing.html'], ['سجل إعطاء الأدوية', 'medrec.html']], links: ['inpatient', 'icu', 'pharm'] },
      { k: 'medaff', n: 'مدير الشؤون الطبية', ic: 'stethoscope', href: 'medaff.html', items: [['متابعة الأقسام الطبية وملاحظات المرور', 'medaff.html']], links: ['nursing', 'opd', 'inpatient'] },
      { k: 'supervisor', n: 'السوبرفايزر', ic: 'clipboard-check', href: 'medaff.html', items: [['المرور على الأقسام وتسليم الوردية', 'medaff.html']], links: ['medaff', 'nursing'] },
      { k: 'archive', n: 'إدارة الأرشيف الطبي', ic: 'archive', href: 'archive.html', items: [['الملف الطبي الموحد', 'records.html'], ['إعارة الملفات والأرشفة الرقمية', 'archive.html']], links: ['reception', 'opd'] },
      { k: 'contract', n: 'قسم المتعاقدين', ic: 'file-signature', href: 'contracts.html', items: [['الأطباء الزائرين والشركات', 'contracts.html'], ['جداول الأطباء', 'doctors.html']], links: ['director', 'treasury'] },
      { k: 'inpatient', n: 'قسم الإيواء', ic: 'bed-double', href: 'wards.html', items: [['الأسرّة والتنويم والخروج', 'wards.html'], ['تغذية المرضى', 'kitchen.html']], links: ['nursing', 'cssd', 'treasury'] },
      { k: 'cssd', n: 'قسم التعقيم', ic: 'shield-plus', href: 'housekeeping.html', items: [['التعقيم المركزي وتجهيز الأسرّة', 'housekeeping.html']], links: ['or', 'inpatient'] },
      { k: 'icu', n: 'قسم العناية الفائقة العامة', ic: 'heart-pulse', href: 'icu.html', items: [['مونيتور الأسرّة والإنذارات', 'icu.html']], links: ['nursing', 'lab', 'ipc'] },
      { k: 'ipc', n: 'وحدة مكافحة العدوى', sub: '(Infection Control)', ic: 'bug', href: 'infection.html', items: [['رصد العدوى والعزل', 'infection.html']], links: ['lab', 'icu', 'inpatient'] },
      { k: 'lab', n: 'قسم المختبرات الطبية', ic: 'flask-conical', href: 'lab.html', items: [['الطلبات والعينات والنتائج', 'lab.html']], links: ['opd', 'treasury', 'ipc'] },
      { k: 'rad', n: 'قسم الأشعة', ic: 'scan', href: 'pacs.html', items: [['عارض الأشعة والتقارير', 'pacs.html']], links: ['opd', 'treasury'] },
      { k: 'opd', n: 'قسم العيادات الخارجية', ic: 'stethoscope', href: 'clinic.html', items: [['عيادة الطبيب والوصفة', 'clinic.html'], ['شاشة الانتظار', 'queue.html']], links: ['reception', 'lab', 'pharm'] },
      { k: 'pharm', n: 'قسم الصيدلية', ic: 'pill', href: 'pharmacy.html', items: [['صرف الوصفات والمخزون', 'pharmacy.html']], links: ['opd', 'stores', 'treasury'] },
      { k: 'amb', n: 'قسم النقل والإسعاف', ic: 'ambulance', href: 'dispatch.html', items: [['مركز الإسعاف والخريطة', 'dispatch.html'], ['تابلت الإسعاف والطوارئ', 'er.html']], links: ['icu', 'opd'] },
    ] },
  ];
  window.ORG = { ORG, units, cashBal, ledger, TREE };
})();
