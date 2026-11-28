/* مولّد مستندات المستشفى: PDF حقيقي ينزل (فواتير، عقود، إيصالات، تقارير، تذاكر…) + Excel
   PDF.doc({...}) يرسم المستند بهوية المستشفى ويحوّله PDF • PDF.xlsx(name, sheets) يطلع ملف Excel حقيقي */
(function () {
  'use strict';
  const LIBS = { h2c: 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js', jspdf: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js', xlsx: 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js', qr: 'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js' };
  const loaded = {};
  const need = k => loaded[k] || (loaded[k] = new Promise((res, rej) => { if ((k === 'h2c' && window.html2canvas) || (k === 'jspdf' && window.jspdf) || (k === 'xlsx' && window.XLSX) || (k === 'qr' && window.qrcode)) return res(); const s = document.createElement('script'); s.src = LIBS[k]; s.onload = res; s.onerror = () => { loaded[k] = null; rej(new Error('ما قدرناش نحمّل مكتبة ' + k)); }; document.head.appendChild(s); }));
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const money = n => Math.round(n).toLocaleString('en-US') + ' د.ل';
  const date = t => new Date(t || Date.now()).toLocaleDateString('ar-LY', { year: 'numeric', month: 'long', day: 'numeric' });
  const ARCH = '<svg viewBox="0 0 100 100" width="38" height="38" fill="none"><path d="M38 6H84a8 8 0 0 1 8 8V86a8 8 0 0 1-8 8H38A24 24 0 0 1 38 46A20 20 0 0 1 38 6Z" fill="#fff"/><text x="63" y="77" text-anchor="middle" font-family="Great Vibes,cursive" font-size="80" fill="#14306e">B</text></svg>';
  const CSS = `
  .abdoc{width:794px;min-height:1123px;background:#fff;color:#0f172a;font-family:'IBM Plex Sans Arabic',Tahoma,sans-serif;direction:rtl;position:relative;padding:44px 52px 90px;box-sizing:border-box;font-size:13.5px;line-height:1.85}
  .abdoc *{box-sizing:border-box}
  .abdoc .hd{display:flex;align-items:center;gap:14px;padding-bottom:18px;border-bottom:3px solid #1d5fb4}
  .abdoc .lg{width:52px;height:52px;border-radius:14px;background:#1d5fb4;display:flex;align-items:center;justify-content:center}
  .abdoc .hd b{font-size:20px;display:block;line-height:1.3}.abdoc .hd small{color:#64748b;font-size:11.5px;display:block}
  .abdoc .hd .no{margin-right:auto;text-align:left;font-size:12px;color:#475569;line-height:1.7}
  .abdoc .hd .no b{font-size:15px;color:#1d5fb4}
  .abdoc h1{font-size:22px;margin:22px 0 4px;color:#0f172a}
  .abdoc .sub{color:#64748b;font-size:12.5px;margin-bottom:16px}
  .abdoc .party{display:grid;grid-template-columns:1fr 1fr;gap:6px 24px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:14px 18px;margin:12px 0 18px}
  .abdoc .party>div{display:flex;gap:8px;align-items:baseline}.abdoc .party em{font-style:normal;color:#64748b;min-width:92px;flex-shrink:0}
  .abdoc table{width:100%;border-collapse:collapse;margin:8px 0 16px;font-size:13px}
  .abdoc th{background:#1d5fb4;color:#fff;font-weight:600;padding:9px 12px;text-align:right}
  .abdoc td{padding:9px 12px;border-bottom:1px solid #e2e8f0;vertical-align:top}
  .abdoc tr:nth-child(even) td{background:#f8fafc}
  .abdoc tfoot td{font-weight:700;background:#eaf2fc!important;color:#1d5fb4;border-top:2px solid #1d5fb4}
  .abdoc h3{font-size:15px;margin:18px 0 6px;color:#1d5fb4}
  .abdoc .notes{background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:10px 14px;font-size:12.5px;color:#78350f;margin:12px 0}
  .abdoc .sigs{display:grid;grid-template-columns:1fr 1fr;gap:30px;margin-top:34px}
  .abdoc .sig{border-top:1.5px solid #94a3b8;padding-top:8px;text-align:center;font-size:12.5px;color:#475569;min-height:90px;position:relative}
  .abdoc .sig img{height:64px;display:block;margin:-74px auto 6px;object-fit:contain}
  .abdoc .stamp{position:absolute;top:210px;left:70px;transform:rotate(-14deg);border:4px solid;border-radius:14px;padding:6px 18px;font-size:26px;font-weight:700;opacity:.8}
  .abdoc .ft{position:absolute;bottom:30px;right:52px;left:52px;display:flex;align-items:center;gap:14px;border-top:1px solid #e2e8f0;padding-top:12px;font-size:10.5px;color:#94a3b8}
  .abdoc .ft .q{width:58px;height:58px;flex-shrink:0}.abdoc .ft .q svg{width:100%;height:100%}
  .abdoc .big{font-size:30px;font-weight:700;color:#1d5fb4}
  .abdoc .kp{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:12px 0}
  .abdoc .kp div{background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:10px 12px;font-size:11.5px;color:#64748b}
  .abdoc .kp b{display:block;font-size:17px;color:#0f172a}
  .abdoc .clause{margin:6px 0}.abdoc .clause b{color:#1d5fb4}
  .abdoc .fromel h2{font-size:18px;margin:6px 0}.abdoc .fromel table td:first-child{width:auto}.abdoc .fromel .sigs{display:grid;grid-template-columns:1fr 1fr;gap:20px}.abdoc .fromel .sig{border:1px dashed #cbd5e1;border-radius:10px;height:auto;padding:6px;text-align:center}.abdoc .fromel .clips{display:flex;gap:8px}.abdoc .fromel .clip{width:130px;height:76px;background:#0f172a;border-radius:8px;color:#fff;font-size:10px;padding:4px}
  .abdoc.small{width:420px;min-height:0;padding:22px 24px 24px}
  .abdoc.small .ft{position:static;margin-top:14px}`;
  function qrSvg(t, cell) { if (!window.qrcode) return ''; const q = qrcode(0, 'M'); q.addData(String(t)); q.make(); return q.createSvgTag({ cellSize: cell || 3, margin: 0, scalable: true }); }
  function build(o) {
    const party = o.party ? `<div class="party">${o.party.map(([k, v]) => `<div><em>${esc(k)}</em><b>${esc(v)}</b></div>`).join('')}</div>` : '';
    const tbl = t => `<table><thead><tr>${t.head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${t.rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody>${t.foot ? `<tfoot>${t.foot.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tfoot>` : ''}</table>`;
    const tables = (o.tables || (o.table ? [o.table] : [])).map(t => (t.title ? `<h3>${esc(t.title)}</h3>` : '') + tbl(t)).join('');
    // التشغيل الفعلي: أسماء التوقيع التجريبية ما تطلعش — يبقى سطر التوقيع للتوقيع باليد
    const DEMO_SIG = ['أ. رحاب', 'أ. سميرة', 'أسماء', 'د. حمزة', 'د. فاطمة الورفلي', 'د. فتحي', 'سلوى', 'شيف رمضان', 'عبدالله', 'ممرضة سلوى', 'هدى', 'م. عبدالحكيم الفيتوري', 'الممرضة سلوى'], LIVE = window.AB && AB.read && AB.read().seeded === 'live';
    if (o.sigs && LIVE) o.sigs = o.sigs.map(s => DEMO_SIG.includes(s.name) ? Object.assign({}, s, { name: '' }) : s);
    const sigs = o.sigs ? `<div class="sigs">${o.sigs.map(s => `<div class="sig">${s.img ? `<img src="${s.img}">` : ''}${esc(s.label)}${s.name ? `<br><b style="color:#0f172a">${esc(s.name)}</b>` : ''}</div>`).join('')}</div>` : '';
    const ver = o.qr || `HSP-DOC:${o.no || ''}:${Date.now().toString(36)}`;
    return `<div class="abdoc ${o.small ? 'small' : ''}"><div class="hd"><span class="lg">${ARCH}</span><div><b>${(window.HOSP||{}).name||'المستشفى'}</b><small>${(window.HOSP||{}).en||''} • ${(window.HOSP||{}).city||''} • ${(window.HOSP||{}).site||''}</small></div>${o.no ? `<div class="no">رقم المستند<br><b>${esc(o.no)}</b><br>${date(o.date)}</div>` : ''}</div>
    ${o.stamp ? `<div class="stamp" style="color:${o.stamp.color || '#10b981'};border-color:${o.stamp.color || '#10b981'}">${esc(o.stamp.text)}</div>` : ''}
    <h1>${esc(o.title)}</h1>${o.subtitle ? `<div class="sub">${esc(o.subtitle)}</div>` : ''}${party}${o.htmlTop || ''}${tables}${o.html || ''}${o.notes ? `<div class="notes">${esc(o.notes)}</div>` : ''}${sigs}
    <div class="ft"><span class="q">${qrSvg(ver)}</span><div>مستند إلكتروني صادر من منظومة ${(window.HOSP||{}).name||'المستشفى'} بتاريخ ${date()}.<br>للتحقق من صحة المستند امسح الرمز بكاميرا الموبايل. ${o.footer ? '<br>' + esc(o.footer) : ''}</div></div></div>`;
  }
  /* html2canvas يلصق الكلمات العربية في بعض — نحطوا كل كلمة في span وحدها باش المسافات تبقى */
  function splitWords(root) {
    const D = root.ownerDocument, w = D.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => n.nodeValue.trim() && !n.parentElement.closest('svg,style') ? 1 : 2 });
    const nodes = []; while (w.nextNode()) nodes.push(w.currentNode);
    nodes.forEach(n => { const f = D.createDocumentFragment(); n.nodeValue.split(/(\s+)/).forEach(p => { if (!p) return; if (/^\s+$/.test(p)) f.append(D.createTextNode(' ')); else {
          // الأرقام (1,500 و 1.5) تبقى كما هي؛ الكلمات العربية تتفصل عن علامات الترقيم والأقواس تتعكس
          const ar = /[ء-ي]/.test(p); // حروف عربية بس (مش علامات الترقيم)
          (ar ? p.split(/([،,.؛:!?؟()«»"])/) : [p]).forEach(q => { if (!q) return; const s = D.createElement('span'); s.style.display = 'inline-block'; s.textContent = ar ? q.replace(/[()«»]/g, ch => ({ '(': ')', ')': '(', '«': '»', '»': '«' })[ch]) : q; f.append(s); });
        } }); n.replaceWith(f); });
  }
  /* نجهز المستند داخل iframe منفصل (اتجاه الصفحة الأم ما يأثرش) */
  async function stage(o) {
    await Promise.all([need('h2c'), need('jspdf'), need('qr')]);
    const fr = document.createElement('iframe');
    fr.style.cssText = 'position:fixed;left:-2400px;top:0;width:900px;height:1400px;border:0;pointer-events:none';
    document.body.appendChild(fr);
    const D = fr.contentDocument;
    D.open(); D.write('<!doctype html><html dir="ltr"><head><meta charset="utf-8"><link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=Great+Vibes&family=Roboto+Slab:wght@800&display=swap" rel="stylesheet"><style>html,body{margin:0;padding:0;background:#fff}' + CSS + '</style></head><body>' + build(o) + '</body></html>'); D.close();
    await new Promise(r => { if (D.readyState === 'complete') return r(); fr.onload = r; setTimeout(r, 3000); });
    try { if (D.fonts) { await D.fonts.ready; await D.fonts.load('600 14px "IBM Plex Sans Arabic"'); await D.fonts.load('700 14px "IBM Plex Sans Arabic"'); } } catch (e) {}
    const el = D.querySelector('.abdoc'); splitWords(el);
    await new Promise(r => setTimeout(r, 150));
    return { el, done: () => fr.remove() };
  }
  async function render(o, scale) {
    const { el, done } = await stage(o);
    try { return await html2canvas(el, { scale: scale || 2, backgroundColor: '#ffffff', useCORS: true, logging: false, windowWidth: 900, scrollX: 0, scrollY: 0 }); } finally { done(); }
  }
  async function doc(o) {
    const toast = m => window.UI && UI.toast && UI.toast(m);
    toast('نجهزوا في المستند…');
    try {
      // كل مستند يتسجّل في السيرفر برمز — الـ QR يفتح صفحة التحقق (صحيح / ملغي / مش موجود)
      if (!o.qr && o.verify !== false) { try { const r = await fetch('/api/docs/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ no: o.no, title: o.title, party: o.party, kind: o.kind, mrn: o.mrn, validTo: o.validTo }) }); if (r.ok) { const j = await r.json(); o = Object.assign({}, o, { qr: j.url, footer: (o.footer ? o.footer + ' • ' : '') + 'رمز التحقق: ' + j.fmt }); if (o.onCode) o.onCode(j); } } catch (e) {} }
      const cv = await render(o, 2), W = 794, PH = o.small ? Math.round(cv.height / cv.width * (o.small ? 420 : W)) : 1123;
      const pw = o.small ? 420 : W, scale = cv.width / pw, pages = o.small ? 1 : Math.max(1, Math.ceil(cv.height / scale / PH - 0.02));
      const { jsPDF } = window.jspdf;
      const pdf = new jsPDF({ unit: 'px', format: [pw, PH], orientation: 'portrait', hotfixes: ['px_scaling'], compress: true });
      // نقص الصفحة عند سطر فاضي باش ما ينقسمش سطر كتابة بين صفحتين
      const cx = cv.getContext('2d'), full = PH * scale, x0 = Math.round(cv.width * .06), xw = Math.round(cv.width * .88);
      const blank = y => { const px = cx.getImageData(x0, y, xw, 1).data; for (let i = 0; i < px.length; i += 16) if (px[i] < 235 || px[i + 1] < 235 || px[i + 2] < 235) return false; return true; };
      const cuts = [0];
      if (!o.small) while (cv.height - cuts[cuts.length - 1] > full + 2) { const s = cuts[cuts.length - 1]; let y = s + Math.floor(full); for (let k = 0; k < 220 * scale && !blank(y); k++) y--; cuts.push(y > s + full * .6 ? y : s + Math.floor(full)); }
      cuts.push(cv.height);
      const n = o.small ? 1 : cuts.length - 1;
      for (let p = 0; p < n; p++) {
        const sy = o.small ? 0 : cuts[p], sh = o.small ? Math.min(full, cv.height) : cuts[p + 1] - cuts[p];
        const part = document.createElement('canvas'); part.width = cv.width; part.height = Math.ceil(full);
        const g = part.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, part.width, part.height); g.drawImage(cv, 0, sy, cv.width, sh, 0, 0, cv.width, sh);
        if (p) pdf.addPage([pw, PH], 'portrait');
        pdf.addImage(part.toDataURL('image/jpeg', .94), 'JPEG', 0, 0, pw, PH);
      }
      pdf.save(o.file || 'hospital.pdf');
      toast('✅ انحفظ ' + (o.file || 'المستند'));
      return true;
    } catch (e) { console.error(e); toast('ما قدرناش نطلعوا PDF — تأكد من الإنترنت (أول مرة بس)'); return false; }
  }
  /* Excel حقيقي: sheets = [{ name, rows: [[...], ...] }] — أول صف عناوين */
  async function xlsx(file, sheets) {
    try {
      await need('xlsx');
      const wb = XLSX.utils.book_new(); wb.Workbook = { Views: [{ RTL: true }] };
      sheets.forEach(s => { const ws = XLSX.utils.aoa_to_sheet(s.rows); ws['!cols'] = s.rows[0].map((_, i) => ({ wch: Math.min(40, Math.max(10, ...s.rows.map(r => String(r[i] == null ? '' : r[i]).length + 2))) })); XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31)); });
      XLSX.writeFile(wb, file);
      window.UI && UI.toast('✅ انحفظ ' + file);
    } catch (e) { console.error(e); window.UI && UI.toast('ما قدرناش نطلعوا Excel — تأكد من الإنترنت (أول مرة بس)'); }
  }
  /* يحول جزء موجود في الصفحة لـ PDF بهوية المستشفى (التوقيعات والرسومات تتحول صور) */
  function fromEl(src, o) {
    const clone = src.cloneNode(true);
    const cs = src.querySelectorAll('canvas'), cc = clone.querySelectorAll('canvas');
    cc.forEach((c, k) => { const im = document.createElement('img'); try { im.src = cs[k].toDataURL(); } catch (e) {} im.style.cssText = `width:${cs[k].offsetWidth || 200}px;height:${cs[k].offsetHeight || 100}px;object-fit:contain`; c.replaceWith(im); });
    clone.querySelectorAll('.noprint,button,.tools,input,select').forEach(x => x.remove());
    clone.querySelectorAll('svg.lucide').forEach(x => x.remove());
    return doc({ ...o, html: `<div class="fromel">${clone.innerHTML}</div>` });
  }
  /* صورة من المستند (للمعاينة والاختبار) */
  async function preview(o) { const c = await render(o, 1); return c.toDataURL('image/jpeg', .85); }
  window.PDF = { doc, xlsx, preview, fromEl, money, date, preload: () => ['h2c', 'jspdf', 'qr'].forEach(k => need(k).catch(() => {})) };
})();
