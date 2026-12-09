/* خريطة البيانات: كل شاشة شن تقرا وتكتب من قاعدة البيانات
   تتبني تلقائياً من كود الشاشات نفسه عند تشغيل السيرفر — فأي شاشة جديدة أو تعديل ينحسب وحده.
   الحساب ياخذ بيانات الشاشات المسموحة له بس، والسيرفر يرفض أي كتابة خارجها. */
'use strict';
const fs = require('fs'), path = require('path');

// بيانات يحتاجها الكل: إنذار المستشفى العام (كود حريق/إخلاء) وعلامة التهيئة
const UNIVERSAL = ['alert', 'seeded'];
// تبويبات حساسة داخل نفس الصفحة: كل تبويب ياخذ بياناته بس (الباقي من الصفحة ما ينبعتش)
const TAB_KEYS = {
  'director.html': { sec: ['corr', 'events'], media: ['posts', 'feedback', 'events'] },
  'finance.html': { tr: ['payv', 'invoices', 'je', 'diffs', 'events', 'payroll', 'att', 'guests', 'pedit', 'approvals', 'ls:hosp.fin.open', 'ls:hosp.fin.lim', 'ls:hosp.fin.closed'], acc: ['je', 'invoices', 'payv', 'diffs', 'bank', 'events', 'ls:hosp.fin.open', 'ls:hosp.fin.closed'], je: ['je', 'events'], bank: ['bank', 'je', 'diffs', 'events', 'ls:hosp.fin.open'], diff: ['diffs', 'je', 'bank', 'events'] },
  'security.html': { sec: ['gate', 'incidents', 'events'], vis: ['visitors', 'gate', 'events'] },
  'support.html': { it: ['tix', 'events'], maint: ['tix', 'faults', 'events'] },
  'lab.html': { rad: ['orders', 'bookings', 'guests', 'pedit', 'events'] },
  'medrec.html': { ph: ['mar', 'marSeed', 'recon', 'rx', 'beds', 'guests', 'pedit', 'events', 'ls:hosp.mar.me'] },
};

function build(WEB) {
  const bus = fs.readFileSync(path.join(WEB, 'js', 'bus.js'), 'utf8');
  const LISTS = JSON.parse(bus.match(/const LISTS = (\[[^\]]*\])/)[1].replace(/'/g, '"'));
  const OBJS = JSON.parse(bus.match(/for \(const k of (\[[^\]]*\])\) if \(!d\[k\]/)[1].replace(/'/g, '"'));
  // بيانات جديدة تنشئها الشاشات بنفسها (d.marSeed = ...) تنضاف للخريطة تلقائياً
  const DOM = new Set(['style', 'className', 'innerHTML', 'textContent', 'value', 'disabled', 'checked', 'hidden', 'src', 'href', 'title', 'dataset', 'onclick', 'onchange', 'oninput', 'id', 'type', 'name']);
  const made = new Set();
  for (const f of fs.readdirSync(WEB).filter(x => x.endsWith('.html'))) for (const m of fs.readFileSync(path.join(WEB, f), 'utf8').matchAll(/\b(?:d|x|dd)\.([a-zA-Z_]\w*)\s*(?:=(?!=)|\|\|=|\?\?=)/g)) if (!DOM.has(m[1])) made.add(m[1]);
  const KEYS = [...new Set([...LISTS, ...OBJS, 'alert', 'events', 'guests', 'seeded', 'payroll', 'onDuty', ...made])];
  const keysIn = txt => KEYS.filter(k => new RegExp('\\.' + k + '\\b').test(txt));

  // دوال المخزن: كل دالة شن تلمس من البيانات، وشن دوال ثانية تنادي
  const defs = [...bus.matchAll(/\n  (?:function\s+(\w+)\s*\(|const\s+(\w+)\s*=\s*(?:\(|async|\w+\s*=>))/g)].map(m => ({ name: m[1] || m[2], at: m.index }));
  const FN = {};
  defs.forEach((d, i) => { const body = bus.slice(d.at, i + 1 < defs.length ? defs[i + 1].at : bus.length); FN[d.name] = { keys: keysIn(body), body }; });
  const names = Object.keys(FN);
  Object.values(FN).forEach(f => { f.calls = names.filter(n => new RegExp('\\b' + n + '\\(').test(f.body)); });
  const closure = (name, seen = new Set()) => { if (seen.has(name) || !FN[name]) return seen; seen.add(name); FN[name].calls.forEach(c => closure(c, seen)); return seen; };
  const fnKeys = name => [...closure(name)].flatMap(n => FN[n].keys);
  // دوال مشتركة في ui.js تقرا من المخزن
  const UI_KEYS = { patientFile: ['rx', 'orders', 'bookings', 'beds', 'guests', 'pedit', 'adm'], pager: [] };

  const pages = {};
  for (const f of fs.readdirSync(WEB).filter(x => x.endsWith('.html'))) {
    const html = fs.readFileSync(path.join(WEB, f), 'utf8'), ks = new Set(UNIVERSAL);
    // الكود داخل الصفحة نفسها (بدون ملفات js المشتركة)
    const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]).join('\n');
    // أسماء المتغيرات اللي فيها بيانات المخزن في هذي الشاشة (d = AB.read() ، AB.update(x => ...))
    const vars = new Set(['d', 'x', 'dd', 'd0']);
    for (const m of inline.matchAll(/(\w+)\s*=\s*AB\.read\(\)/g)) vars.add(m[1]);
    for (const m of inline.matchAll(/AB\.(?:update|on)\(\s*(?:async\s*)?\(?\s*(\w+)/g)) vars.add(m[1]);
    const base = '(?:\\b(?:' + [...vars].join('|') + ')|AB\\.read\\(\\))\\s*';
    KEYS.filter(k => new RegExp(base + '\\.' + k + '\\b').test(inline) || new RegExp(base + "\\[\\s*'" + k + "'").test(inline)).forEach(k => ks.add(k));
    for (const m of inline.matchAll(/\bAB\.(\w+)\s*\(/g)) fnKeys(m[1]).forEach(k => ks.add(k));
    for (const m of inline.matchAll(/\bAB\.(\w+)\b(?!\s*\()/g)) if (FN[m[1]]) fnKeys(m[1]).forEach(k => ks.add(k)); // دالة متبعتة كـ callback
    Object.entries(UI_KEYS).forEach(([fn, k]) => { if (new RegExp('UI\\.' + fn + '\\b').test(inline)) k.forEach(x => ks.add(x)); });
    if (/src="js\/hr\.js"/.test(html) && /\bHR\.\w+\(/.test(inline)) ['payroll', 'att', 'attReal'].forEach(k => ks.add(k)); // حسابات الرواتب بس لو الشاشة تستخدمها فعلاً
    for (const m of inline.matchAll(/UI\.(?:load|save)\(\s*'([^']+)'(\s*\+)?/g)) ks.add('ls:' + m[1] + (m[2] ? '*' : ''));
    if (/AB\.read\(\)\s*\)/.test(inline) || /\bperson\(|patName\(/.test(inline)) ['guests', 'pedit'].forEach(k => ks.add(k));
    if (/\bAB\.fin(?:Today|DayOf)\b/.test(inline)) ks.add('ls:hosp.fin.closed'); // اليوم المالي يحتاج أوقات إقفال الخزينة (الكتابة للخزينة بس — السيرفر)
    pages[f] = ks;
  }
  // كل البيانات اللي الواجهة تقدر تكتبها (للمدير)
  return { pages, KEYS, LISTS, tabKeys: TAB_KEYS };
}

// مفاتيح حساب معيّن حسب شاشاته
function keysFor(map, pageList) {
  if (pageList.includes('*')) return null; // null = كل شي
  const out = new Set(UNIVERSAL);
  for (const p of pageList) {
    const [f, q] = p.split('?'), t = q && new URLSearchParams(q).get('t');
    const tk = map.tabKeys[f];
    // صفحة بتبويبات حساسة: لو الحساب عنده تبويب معيّن، ياخذ بيانات تبويبه بس
    if (tk && t && tk[t]) { tk[t].forEach(k => out.add(k)); continue; }
    if (tk && !t && pageList.some(x => x.startsWith(f + '?'))) continue;
    (map.pages[f] || []).forEach(k => out.add(k));
  }
  return out;
}
// هل المفتاح مسموح (يدعم مفاتيح بادئة مثل ls:hosp.or.*)
function allowed(set, key) {
  if (!set) return true;
  if (set.has(key)) return true;
  for (const k of set) if (k.endsWith('*') && key.startsWith(k.slice(0, -1))) return true;
  return false;
}
module.exports = { build, keysFor, allowed, UNIVERSAL };
