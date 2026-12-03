/* العنوان الثابت المجاني (Cloudflare Worker على workers.dev) — ما يتبدلش أبداً
   يوصّل كل طلب للمنظومة اللي على جهاز المستشفى عن طريق الرابط المؤقت (trycloudflare) المحفوظ في KV
   الرابط المؤقت لو تبدل: tools/public-link.js يحدّثه هنا وحده.
   ويبعت للسيرفر: عنوان الزائر الحقيقي، والعنوان الثابت — مع مفتاح سري (EDGE_KEY) باش السيرفر يصدّقهم */
const OFF = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>المنظومة مش متاحة — مستشفى بيروت</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:linear-gradient(160deg,#0a1f44,#1d5fb4);font-family:Tahoma,Arial,sans-serif;color:#fff;text-align:center;padding:24px}h1{font-size:21px}p{opacity:.9;line-height:1.9}button{margin-top:14px;height:50px;padding:0 26px;border:0;border-radius:14px;background:#fff;color:#0a1f44;font-weight:700;font-size:16px}</style></head>
<body><div><h1>المنظومة مش متاحة توّا</h1><p>جهاز المنظومة في المستشفى طافي أو مش متصل بالإنترنت.<br>جرّب بعد شوية.</p><button onclick="location.reload()">جرّب مرة ثانية</button></div></body></html>`;
const off = () => new Response(OFF, { status: 503, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'retry-after': '30' } });
export default {
  async fetch(req, env) {
    const target = await env.CFG.get('target', { cacheTtl: 30 }); if (!target) return off();
    const me = new URL(req.url), t = new URL(target), u = new URL(req.url); u.protocol = t.protocol; u.hostname = t.hostname; u.port = '';
    const h = new Headers(req.headers); h.delete('host');
    h.set('x-bh-ip', req.headers.get('cf-connecting-ip') || ''); h.set('x-bh-host', me.host); h.set('x-bh-key', env.EDGE_KEY || '');
    let res;
    try { res = await fetch(u.toString(), { method: req.method, headers: h, body: ['GET', 'HEAD'].includes(req.method) ? undefined : req.body, redirect: 'manual' }); }
    catch (e) { return off(); }
    if (res.status === 530 || res.status === 502 || res.status === 1033) return off(); // النفق طافي أو اتبدل ولسه ما اتحدثش
    const out = new Response(res.body, res), loc = out.headers.get('location');
    if (loc && loc.startsWith(t.origin)) out.headers.set('location', me.origin + loc.slice(t.origin.length));
    return out;
  },
};
