/* عرض كاميرا التلفون الحي:
   - الفيديو نفسه يجي مباشرة من التلفون للشاشة (WebRTC) — سلس، وما يمرش على السيرفر
   - المربعات والمناطق من خدمة المراقبة تنرسم فوقه
   - لو الاتصال المباشر ما نجحش (شبكتين مختلفتين) نرجعوا للصور المتتالية */
window.CamView = function (root, onStatus, opts) {
  const maxH = (opts && opts.maxH) || (() => window.innerHeight * 0.6);
  root.innerHTML = '<div style="position:relative;display:inline-block;max-width:100%;line-height:0"><video autoplay muted playsinline style="border-radius:14px;display:none"></video><img alt="" style="border-radius:14px;display:none"><canvas style="position:absolute;top:0;left:0;pointer-events:none"></canvas></div>';
  const video = root.querySelector('video'), cv = root.querySelector('canvas'), img = root.querySelector('img');
  let pc = null, started = 0, retry = 0, busy = false, stamps = [], last = {}, connecting = false, relayed = false, relayErr = '';
  const api = async (u, b) => { const r = await fetch('/api/mon/' + u, b ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) } : { cache: 'no-store' }); if (!r.ok) throw new Error(r.status); return r.json(); };
  const direct = () => pc && pc.connectionState === 'connected' && video.videoWidth > 0;
  function drop(wait) { if (pc) { pc.close(); pc = null; } video.srcObject = null; retry = Date.now() + (wait || 4000); }
  async function connect() {
    connecting = true;
    const cfg = await window.CamView.ice(); relayErr = cfg.error || '';
    const me = pc = new RTCPeerConnection({ iceServers: cfg.iceServers }); started = Date.now(); relayed = false; connecting = false;
    me.addEventListener('connectionstatechange', async () => {
      if (me.connectionState !== 'connected') return;
      const st = await me.getStats(); let pair = null;
      st.forEach(r => { if (r.type === 'transport' && r.selectedCandidatePairId) pair = st.get(r.selectedCandidatePairId); });
      if (pair) relayed = [pair.localCandidateId, pair.remoteCandidateId].some(i => (st.get(i) || {}).candidateType === 'relay');
    });
    const id = 'v' + Math.random().toString(36).slice(2, 10);
    me.addTransceiver('video', { direction: 'recvonly' });
    me.ontrack = e => { video.srcObject = e.streams[0] || new MediaStream([e.track]); video.play().catch(() => {}); };
    try {
      await me.setLocalDescription(await me.createOffer());
      await window.CamView.gathered(me);
      await api('rtc', { id, offer: me.localDescription.sdp });
      for (let i = 0; i < 20 && pc === me; i++) {
        await new Promise(r => setTimeout(r, 600));
        const j = await api('rtc?id=' + id);
        if (j.answer) { await me.setRemoteDescription({ type: 'answer', sdp: j.answer }); return; }
      }
      if (pc === me) drop();
    } catch (e) { if (pc === me) drop(); }
  }
  /* الصورة تكبر لين تعبّي المكان (حتى لو جاية صغيرة من التلفون) */
  function fit(el) {
    const nw = el.videoWidth || el.naturalWidth, nh = el.videoHeight || el.naturalHeight; if (!nw) return;
    const W = root.clientWidth - (parseFloat(getComputedStyle(root).paddingLeft) || 0) * 2, k = Math.min(W / nw, maxH() / nh);
    el.style.width = Math.floor(nw * k) + 'px'; el.style.height = Math.floor(nh * k) + 'px';
  }
  function tag(g, text, cx, y, col, w) {
    const tw = g.measureText(text).width + 14, th = parseInt(g.font.split('px')[0].split(' ').pop(), 10) + 10;
    const x = Math.max(2, Math.min(w - tw - 2, cx - tw / 2)), ty = Math.max(2, y);
    g.fillStyle = col; g.beginPath(); if (g.roundRect) g.roundRect(x, ty, tw, th, th / 2); else g.rect(x, ty, tw, th); g.fill();
    g.fillStyle = '#fff'; g.fillText(text, x + tw / 2, ty + th / 2 + 1);
  }
  function draw(j) {
    const el = direct() ? video : img; fit(el);
    const w = el.clientWidth, h = el.clientHeight; if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; cv.style.width = w + 'px'; cv.style.height = h + 'px'; }
    const g = cv.getContext('2d'); g.clearRect(0, 0, w, h); if (!w) return;
    const size = Math.round(Math.max(11, Math.min(19, w / 42)));
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.direction = 'rtl'; g.font = '700 ' + size + 'px Tahoma, Arial, sans-serif';
    (j.polys || []).forEach(p => {
      g.beginPath(); p.forEach((q, i) => i ? g.lineTo(q[0] * w, q[1] * h) : g.moveTo(q[0] * w, q[1] * h)); g.closePath();
      g.fillStyle = 'rgba(229,52,58,.2)'; g.fill(); g.setLineDash([10, 7]); g.lineWidth = 2.5; g.strokeStyle = '#ff5a5f'; g.stroke(); g.setLineDash([]);
      const xs = p.map(q => q[0]), cx = (Math.min(...xs) + Math.min(1, Math.max(...xs))) / 2;
      tag(g, '⚠ منطقة الخطر', cx * w, h - size - 20, 'rgba(197,34,40,.92)', w);
    });
    if ((j.polys || []).length) { const edge = Math.min(...j.polys.flat().map(q => q[0])); if (edge > 0.25) tag(g, '✓ منطقة آمنة', edge * w / 2, h - size - 20, 'rgba(14,124,74,.92)', w); }
    g.lineWidth = 3; g.strokeStyle = '#38bdf8';
    (j.lines || []).forEach(l => { g.beginPath(); g.moveTo(l[0] * w, l[1] * h); g.lineTo(l[2] * w, l[3] * h); g.stroke(); });
    (j.boxes || []).forEach(b => {
      const x = b[0] * w, y = b[1] * h, bw = b[2] * w, bh = Math.min(h - y, b[3] * h), col = b[4] ? '#ff3b3b' : '#22e06a', c = Math.min(26, bw / 3, bh / 4);
      g.lineWidth = 1.5; g.strokeStyle = col; g.globalAlpha = 0.55; g.strokeRect(x, y, bw, bh); g.globalAlpha = 1;
      // زوايا سميكة
      g.lineWidth = b[4] ? 5 : 4; g.beginPath();
      [[x, y, 1, 1], [x + bw, y, -1, 1], [x, y + bh, 1, -1], [x + bw, y + bh, -1, -1]].forEach(([px, py, dx, dy]) => { g.moveTo(px + dx * c, py); g.lineTo(px, py); g.lineTo(px, py + dy * c); });
      g.stroke();
      tag(g, (b[5] ? b[5] + ' ' : '') + (b[4] ? '⚠ في الخطر' : '✓ آمن'), x + bw / 2, y - size - 13, b[4] ? '#e5343a' : '#128a4a', w);
    });
  }
  window.addEventListener('resize', () => draw(last));
  setInterval(async () => {
    if (busy || document.hidden) return; busy = true;
    try {
      const j = await api(direct() ? 'view?lite=1' : 'view'), sending = j.rawAge < 6000, fresh = j.age < 6000;
      if (pc && (['failed', 'closed', 'disconnected'].includes(pc.connectionState) || !sending || (!direct() && Date.now() - started > 25000))) drop(!sending ? 1000 : 15000);
      if (sending && !pc && !connecting && Date.now() > retry && window.RTCPeerConnection) connect();
      const d = direct();
      if (d) Object.assign(video.style, { display: 'block', position: '', opacity: '' });
      else Object.assign(video.style, pc ? { display: 'block', position: 'absolute', opacity: '0', width: '2px', height: '2px' } : { display: 'none' });
      const showImg = !d && !!j.jpeg; img.style.display = showImg ? 'block' : 'none'; stamps = stamps.filter(t => Date.now() - t < 5000);
      if (showImg && img.src !== j.jpeg) { stamps.push(Date.now()); img.src = j.jpeg; await img.decode().catch(() => {}); }
      draw(last = fresh ? j : {});
      onStatus(j, { sending, fresh, direct: d, relayed: d && relayed, relayErr, fps: Math.round(stamps.length / 5 * 10) / 10, frame: d ? video : showImg ? img : null });
    } catch (e) {}
    busy = false;
  }, 100);
};
// عناوين الاتصال من السيرفر (فيها خدمة الترحيل لو مفعّلة)
window.CamView.ice = (() => {
  let at = 0, val = null;
  return async () => {
    if (val && Date.now() - at < (val.error ? 30000 : 36e5)) return val;
    try { const r = await fetch('/api/mon/ice', { cache: 'no-store' }); if (!r.ok) throw 0; val = await r.json(); at = Date.now(); }
    catch (e) { return val || { iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }] }; }
    return val;
  };
})();
// ننتظروا تجميع عناوين الاتصال (بحد أقصى 4 ثواني)
window.CamView.gathered = pc => new Promise(done => { if (pc.iceGatheringState === 'complete') return done(); const t = setTimeout(done, 4000); pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); done(); } }); });

/* ===== شاشة المراقبة الحية المقسّمة: صورة كبيرة + لوحة الأشخاص والأرقام + آخر التنبيهات ===== */
window.CamView.card = function (head) {
  if (!head) return;
  const st = document.createElement('style');
  st.textContent = `
#phoneLive[hidden]{display:none!important}
#phoneLive{background:linear-gradient(160deg,#0a1830,#0f2547);color:#eaf2ff;border-radius:24px;overflow:hidden;margin-bottom:18px;box-shadow:0 18px 50px rgba(8,20,45,.35);display:flex;flex-direction:column;border:2px solid transparent;transition:border-color .3s,box-shadow .3s}
#phoneLive.alarm{border-color:#ff4d52;box-shadow:0 0 0 5px rgba(255,77,82,.28),0 18px 50px rgba(8,20,45,.35)}
#phoneLive .lh{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:14px 18px;border-bottom:1px solid rgba(255,255,255,.08)}
#phoneLive .lh h3{margin:0;font-size:18px;color:#fff}
#phoneLive .rec{display:inline-flex;align-items:center;gap:7px;background:rgba(255,77,82,.16);color:#ff8a8e;border-radius:99px;padding:4px 12px;font-size:12.5px;font-weight:700}
#phoneLive .rec i{width:9px;height:9px;border-radius:50%;background:#ff4d52;animation:lvb 1.2s infinite}
@keyframes lvb{50%{opacity:.25}}
#phoneLive .end{margin-inline-start:auto;font-weight:700;font-size:13.5px}
#phoneLive .full{background:rgba(255,255,255,.1);color:#fff;border:0;border-radius:11px;padding:9px 15px;font:700 13.5px inherit;cursor:pointer}
#phoneLive .full:hover{background:rgba(255,255,255,.2)}
#phoneLive .lb{display:grid;grid-template-columns:minmax(0,1fr) 330px;min-height:0;flex:1}
#phoneLive .stage{position:relative;background:#050c19;display:flex;align-items:center;justify-content:center;min-height:320px;overflow:hidden}
#phoneLive .vid{width:100%;text-align:center;padding:12px;box-sizing:border-box}
#phoneLive .banner{position:absolute;top:16px;left:50%;transform:translateX(-50%);background:#e5343a;color:#fff;border-radius:99px;padding:9px 22px;font-weight:700;font-size:15px;white-space:nowrap;animation:lvb 1s infinite;display:none}
#phoneLive.alarm .banner{display:block}
#phoneLive .side2>*{flex-shrink:0}
#phoneLive .side2{display:flex;flex-direction:column;gap:12px;padding:14px;min-height:0;border-inline-start:1px solid rgba(255,255,255,.08)}
#phoneLive .big{display:grid;grid-template-columns:1fr 1fr;gap:10px}
#phoneLive .tile{background:rgba(255,255,255,.07);border-radius:16px;padding:10px 8px;text-align:center}
#phoneLive .tile small{display:block;font-size:12px;color:#9fb8da}
#phoneLive .tile b{display:block;font-size:38px;line-height:1.25;color:#fff}
#phoneLive .tile.mini b{font-size:23px}
#phoneLive .tile.bad{background:linear-gradient(135deg,#9b1c1c,#e5484d)}#phoneLive .tile.bad small{color:#fff}
#phoneLive .three{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
#phoneLive h4{margin:4px 0 0;font-size:13px;color:#9fb8da;font-weight:700}
#phoneLive .ppl{display:grid;grid-template-columns:repeat(3,1fr);grid-auto-rows:max-content;gap:8px;align-content:start;max-height:230px;overflow:auto}
#phoneLive .p{background:rgba(255,255,255,.06);border-radius:12px;overflow:hidden;border:2px solid #1f9d5c;text-align:center}
#phoneLive .p.in{border-color:#ff4d52}
#phoneLive .p canvas{width:100%;height:84px;display:block;background:#050c19}
#phoneLive .p span{display:block;font-size:11.5px;font-weight:700;padding:3px 0;background:#157a47}
#phoneLive .p.in span{background:#d12f35}
#phoneLive .none{grid-column:1/-1;color:#7e97bd;font-size:13px;padding:10px 0;text-align:center}
#phoneLive .evs{display:flex;flex-direction:column;gap:7px;overflow:auto;max-height:190px}
#phoneLive .ev{display:flex;gap:9px;align-items:center;background:rgba(255,255,255,.06);border-radius:11px;padding:6px}
#phoneLive .ev img{width:54px;height:40px;object-fit:cover;border-radius:7px;flex-shrink:0}
#phoneLive .ev div{min-width:0;font-size:12px;line-height:1.5}#phoneLive .ev small{display:block;color:#8ea6cc}
#phoneLive:fullscreen{border-radius:0;margin:0;border-width:3px}
#phoneLive:fullscreen .lb{grid-template-rows:minmax(0,1fr)}
#phoneLive:fullscreen .side2{overflow:auto}
@media (max-width:1100px){#phoneLive .lb{grid-template-columns:1fr}#phoneLive .side2{border:0}}`;
  document.head.appendChild(st);
  const box = document.createElement('div'); box.id = 'phoneLive'; box.hidden = true;
  const tile = (k, l, cls) => `<div class="tile ${cls || ''}"><small>${l}</small><b data-k="${k}">0</b></div>`;
  box.innerHTML = `<div class="lh"><span class="rec"><i></i>بث حي</span><h3>📱 كاميرا التلفون</h3><span class="end"></span><button class="full" type="button">⛶ ملء الشاشة</button></div>
<div class="lb"><div class="stage"><div class="vid"></div><div class="banner">🚨 فيه شخص في منطقة الخطر</div></div>
<aside class="side2"><div class="big">${tile('people', 'قدام الكاميرا توّا')}${tile('danger', 'في منطقة الخطر')}</div>
<div class="three">${tile('inn', 'دخلوا اليوم', 'mini')}${tile('out', 'طلعوا اليوم', 'mini')}${tile('alerts', 'تنبيهات اليوم', 'mini')}</div>
<h4>الأشخاص قدام الكاميرا</h4><div class="ppl"></div><h4>آخر التنبيهات</h4><div class="evs"><div class="none">ما فيش تنبيهات</div></div></aside></div>`;
  head.after(box);
  const $ = s => box.querySelector(s), end = $('.end'), ppl = $('.ppl'), full = $('.full');
  full.onclick = () => document.fullscreenElement ? document.exitFullscreen() : box.requestFullscreen && box.requestFullscreen();
  document.addEventListener('fullscreenchange', () => { full.textContent = document.fullscreenElement === box ? '✕ خروج من ملء الشاشة' : '⛶ ملء الشاشة'; window.dispatchEvent(new Event('resize')); });

  /* صورة صغيرة لكل شخص، مقصوصة من البث نفسه (ما تتحفظش) */
  function people(boxes, frame) {
    const list = frame ? boxes.slice().sort((a, b) => (b[4] - a[4]) || ((a[5] || 99) - (b[5] || 99))).slice(0, 12) : [];
    if (!list.length) { ppl.innerHTML = '<div class="none">ما فيش حد قدام الكاميرا</div>'; return; }
    if (ppl.querySelector('.none')) ppl.innerHTML = '';
    while (ppl.children.length > list.length) ppl.lastChild.remove();
    while (ppl.children.length < list.length) { const d = document.createElement('div'); d.className = 'p'; d.innerHTML = '<canvas width="96" height="128"></canvas><span></span>'; ppl.appendChild(d); }
    const W = frame.videoWidth || frame.naturalWidth, H = frame.videoHeight || frame.naturalHeight;
    list.forEach((b, i) => {
      const d = ppl.children[i], c = d.firstChild, g = c.getContext('2d');
      d.className = 'p' + (b[4] ? ' in' : ''); d.lastChild.textContent = (b[5] ? 'شخص ' + b[5] + ' • ' : '') + (b[4] ? 'خطر' : 'آمن');
      const sx = Math.max(0, b[0] * W), sy = Math.max(0, b[1] * H), sw = Math.min(W - sx, b[2] * W), sh = Math.min(H - sy, b[3] * H);
      g.clearRect(0, 0, 96, 128); if (sw < 2 || sh < 2) return;
      const k = Math.min(96 / sw, 128 / sh); g.drawImage(frame, sx, sy, sw, sh, (96 - sw * k) / 2, (128 - sh * k) / 2, sw * k, sh * k);
    });
  }

  let evAt = 0, evSig = '';
  async function events() {
    try {
      const list = ((await (await fetch('/api/mon/live', { cache: 'no-store' })).json()).events || []).filter(e => e.cam === 'phone').slice(0, 4), sig = list.map(e => e.id).join();
      if (sig === evSig) return; evSig = sig;
      const evs = $('.evs'); evs.textContent = '';
      list.forEach(e => {
        const d = document.createElement('div'); d.className = 'ev';
        if (e.hasThumb) { const im = document.createElement('img'); im.src = '/api/mon/thumb?id=' + e.id; im.alt = ''; im.onerror = () => im.remove(); d.appendChild(im); }
        const t = document.createElement('div'), s = document.createElement('small');
        t.textContent = e.msg; s.textContent = new Date(e.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); t.appendChild(s); d.appendChild(t); evs.appendChild(d);
      });
      if (!list.length) evs.innerHTML = '<div class="none">ما فيش تنبيهات</div>';
    } catch (e) {}
  }

  let cropAt = 0;
  const maxH = () => document.fullscreenElement === box && window.innerWidth > 1100 ? $('.stage').clientHeight - 24 : window.innerHeight * 0.7;
  window.CamView($('.vid'), (j, s) => {
    const was = box.hidden; box.hidden = !s.sending && !s.direct; if (box.hidden) return;
    const boxes = s.fresh ? j.boxes || [] : [], danger = boxes.filter(x => x[4]).length;
    box.querySelectorAll('b[data-k]').forEach(b => {
      const k = b.dataset.k; b.textContent = k === 'danger' ? danger : k === 'people' ? (s.fresh ? j.people || 0 : 0) : j[k] || 0;
      if (k === 'danger') b.parentNode.classList.toggle('bad', danger > 0);
    });
    box.classList.toggle('alarm', danger > 0);
    end.textContent = !s.fresh ? '⏳ نجهّزوا (لين نص دقيقة)' : s.direct ? (s.relayed ? '● فيديو سلس (عبر الترحيل)' : '● اتصال مباشر') : 'صور متتالية — ' + (s.fps || 0) + ' في الثانية من التلفون' + (s.relayErr ? ' • ⚠ ' + s.relayErr : '');
    end.style.color = !s.fresh || (!s.direct && s.fps < 2) ? '#fbbf24' : '#4ade80';
    if (Date.now() - cropAt > 400) { cropAt = Date.now(); people(boxes, s.frame); }
    if (Date.now() - evAt > 4000 || was) { evAt = Date.now(); events(); }
  }, { maxH });
};
