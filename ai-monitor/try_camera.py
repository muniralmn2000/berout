# -*- coding: utf-8 -*-
"""تجربة حية بكاميرا الجهاز: تشوف كيف المراقبة تكشف الأشخاص.
البث يبقى على الجهاز (127.0.0.1) وما يتحفظ أي فيديو. لو فيه كاميرا رابطها webcam في المنظومة: الأرقام والتنبيهات
(مع صورة صغيرة لكل تنبيه) تتحفظ في لوحة المراقبة. الكاميرا تنطفي لما تسكّر الصفحة.
التشغيل:  python try_camera.py            (كاميرا الجهاز)
          python try_camera.py --demo     (الفيديو التجريبي)"""
import base64
import json
import os
import sys
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import cv2
import numpy as np

from analytics import CamAnalytics
from client import Api
from detector import PersonDetector
from tracker import Tracker

HERE = os.path.dirname(os.path.abspath(__file__))
PORT = int(os.environ.get("TRY_PORT") or 8798)
DEMO = "--demo" in sys.argv
STATE = {"people": 0, "in_zone": False, "alerts": 0, "cross": 0, "err": "", "saved": ""}
TEST_FILE = os.environ.get("TRY_FILE")  # للفحص: ملف فيديو مكان الكاميرا
# الرسم الافتراضي لو المنظومة ما فيهاش كاميرا webcam
DEF_CAM = {"id": "laptop", "lines": [{"id": "Lw", "name": "خط", "a": [0.42, -0.1], "b": [0.42, 1.2]}],
           "zones": [{"id": "Zw", "name": "منطقة ممنوعة", "type": "forbidden", "poly": [[0.68, -0.1], [1.1, -0.1], [1.1, 1.2], [0.68, 1.2]]}]}


def system_camera():
    """كاميرا المنظومة اللي رابطها webcam (من ملف .env نفس خدمة المراقبة)."""
    env = {}
    p = os.path.join(HERE, ".env")
    if os.path.exists(p):
        for line in open(p, encoding="utf-8-sig"):
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.split("=", 1)
                env[k.strip()] = v.strip().strip('"')
    base, token = os.environ.get("HOSP_URL") or env.get("HOSP_URL"), os.environ.get("MONITOR_TOKEN") or env.get("MONITOR_TOKEN")
    if DEMO or not base or not token:
        return None, None, {}
    try:
        api = Api(base, token, timeout=5)
        cfg = api.config()
        cam = next((c for c in cfg.get("cameras", []) if c.get("url") == "webcam" and c.get("enabled", True)), None)
        return (api, cam, cfg) if cam else (None, None, {})
    except Exception:
        STATE["saved"] = "⚠ المنظومة مش متاحة — التجربة ما تتحفظش"
        return None, None, {}


def send(api, cam, an, alerts, frame, snap):
    rep = an.report()
    try:
        r = api.ingest({"cam": cam["id"], "ts": time.time(), "ok": True, "err": "", "fps": 5, "lastFrame": time.time(),
                        "people": rep["people"], "lines": rep["lines"], "zones": rep["zones"], "alerts": alerts[:20]})
        if snap or r.get("snapReq"):
            jpg = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 80])[1].tobytes()
            api.snapshot(cam["id"], "data:image/jpeg;base64," + base64.b64encode(jpg).decode(), frame.shape[1], frame.shape[0])
        STATE["saved"] = "✓ تتحفظ في لوحة المراقبة"
    except Exception:
        STATE["saved"] = "⚠ ما قدرناش نحفظوا في المنظومة"
JPEG = [None]
STOP = threading.Event()
SEEN = [time.time()]  # آخر مرة المتصفح طلب فيها شي


def camera_loop():
    det = PersonDetector(os.path.join(HERE, "models", "yolox_nano.onnx"), threads=2)
    path = os.path.join(HERE, "samples", "vtest.avi") if DEMO else TEST_FILE
    cap = cv2.VideoCapture(path) if path else cv2.VideoCapture(0, cv2.CAP_DSHOW)
    if not cap.isOpened():
        STATE["err"] = "ما قدرناش نفتحوا الكاميرا — سكّر أي برنامج يستعمل فيها وجرّب مرة ثانية"
        return
    api, cam, cfg = system_camera()
    cam = cam or DEF_CAM
    th = dict(cfg.get("thresholds") or {})
    th["forbidCooldownSec"] = 20  # للتجربة: تنبيه جديد كل 20 ثانية
    an, tracker = CamAnalytics(cam, th), Tracker()
    pending, last_send, first = [], 0, True
    try:
        while not STOP.is_set():
            ok, f = cap.read()
            if not ok:
                if path:
                    cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                    continue
                STATE["err"] = "انقطعت الكاميرا"
                break
            if not path:
                f = cv2.flip(f, 1)  # زي المراية، أسهل في التجربة
            h, w = f.shape[:2]
            clean = f.copy()
            now = time.time()
            boxes = det(f)
            new = an.step(tracker.update(boxes, now), clean, now)
            pending += new
            STATE["alerts"] += len(new)
            px = lambda p: (int(p[0] * w), int(p[1] * h))
            polys = [np.array([px(p) for p in z["poly"]], np.int32) for z in an.zones if z.get("type") == "forbidden" and len(z.get("poly", [])) > 2]
            if polys:
                shade = f.copy()
                cv2.fillPoly(shade, polys, (60, 60, 230))
                f = cv2.addWeighted(shade, 0.25, f, 0.75, 0)
            for ln in an.lines:
                cv2.line(f, px(ln["a"]), px(ln["b"]), (80, 200, 60), 3)
            in_zone = False
            for x, y, bw, bh, score in boxes:
                foot = (float(x + bw / 2), float(min(y + bh, h - 1)))
                inside = any(cv2.pointPolygonTest(pg, foot, False) >= 0 for pg in polys)
                in_zone = in_zone or inside
                col = (50, 50, 235) if inside else (80, 220, 80)
                cv2.rectangle(f, (int(x), int(y)), (int(x + bw), int(y + bh)), col, 3)
                cv2.putText(f, "person %d%%" % int(score * 100), (int(x) + 4, max(22, int(y) + 22)), cv2.FONT_HERSHEY_SIMPLEX, 0.7, col, 2)
            STATE.update(people=len(boxes), in_zone=in_zone)
            JPEG[0] = cv2.imencode(".jpg", f, [cv2.IMWRITE_JPEG_QUALITY, 75])[1].tobytes()
            if now - last_send >= 3 or new:
                last_send = now
                STATE["cross"] += sum(v["in"] + v["out"] for v in an.delta.values())
                if api:
                    send(api, cam, an, pending, clean, first)
                    pending, first = [], False
                else:
                    an.report()
                    pending = []
            if time.time() - SEEN[0] > 20:  # الصفحة اتسكّرت
                STOP.set()
            time.sleep(0.08)
    finally:
        cap.release()


PAGE = """<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>تجربة الكاميرا — مستشفى بيروت</title><style>
body{margin:0;background:#0b1a33;color:#fff;font-family:Tahoma,Arial,sans-serif;text-align:center;padding:16px}
img{max-width:100%;max-height:66vh;border-radius:14px;background:#000;min-height:240px}
.row{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin:12px 0}.k{background:#16294a;border-radius:12px;padding:10px 20px;min-width:130px}.k b{display:block;font-size:30px}
#al{font-size:18px;font-weight:700;border-radius:12px;padding:12px;margin:8px auto;max-width:640px;background:#16294a}#al.on{background:#e5484d}
button{border:0;border-radius:12px;padding:12px 24px;font-size:15px;font-weight:700;cursor:pointer}p{opacity:.85;line-height:1.9}</style></head><body>
<h2>تجربة المراقبة الحية</h2><div id="al">…</div><div id="sv" style="margin-bottom:8px;font-weight:700;color:#7ee2a8"></div><img src="/stream" alt="">
<div class="row"><div class="k">أشخاص قدام الكاميرا<b id="p">0</b></div><div class="k">عبور الخط الأخضر<b id="c">0</b></div><div class="k">تنبيهات المنطقة الحمراء<b id="a">0</b></div></div>
<p>جرّب: قوم من قدام الكاميرا وارجع • تحرك يمين ويسار فوق الخط الأخضر • ادخل المنطقة الحمراء (يمين الصورة)<br>ما يتحفظ أي فيديو. لما يكتب «تتحفظ»، كل تنبيه يتسجل مع صورة صغيرة في لوحة المراقبة.</p>
<button onclick="fetch('/stop',{method:'POST'}).then(()=>document.body.innerHTML='<h2>انطفت الكاميرا ✓ تقدر تسكّر الصفحة</h2>')">أوقف الكاميرا</button>
<script>setInterval(()=>fetch('/status').then(r=>r.json()).then(s=>{p.textContent=s.people;c.textContent=s.cross;a.textContent=s.alerts;sv.textContent=s.saved;
al.className=s.in_zone?'on':'';al.textContent=s.err||(s.in_zone?'🚨 تنبيه: دخول منطقة ممنوعة':s.people?'✓ المكان طبيعي':'ما فيش حد قدام الكاميرا')}).catch(()=>{}),500)</script></body></html>"""


class Server(ThreadingHTTPServer):
    allow_reuse_address = False  # ويندوز يسمح بنسختين على نفس المنفذ لو ما قفلناهاش


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def ok_host(self):
        return self.headers.get("Host", "") in ("127.0.0.1:%d" % PORT, "localhost:%d" % PORT)

    def send(self, body, ctype):
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if not self.ok_host():
            return self.send_error(403)
        SEEN[0] = time.time()
        if self.path == "/":
            return self.send(PAGE.encode("utf-8"), "text/html; charset=utf-8")
        if self.path == "/status":
            return self.send(json.dumps(STATE).encode("utf-8"), "application/json")
        if self.path == "/stream":
            self.send_response(200)
            self.send_header("Content-Type", "multipart/x-mixed-replace; boundary=f")
            self.end_headers()
            try:
                while not STOP.is_set():
                    if JPEG[0]:
                        self.wfile.write(b"--f\r\nContent-Type: image/jpeg\r\n\r\n" + JPEG[0] + b"\r\n")
                        SEEN[0] = time.time()
                    time.sleep(0.1)
            except OSError:
                pass
            return
        self.send_error(404)

    def do_POST(self):
        origin = self.headers.get("Origin", "")
        if not self.ok_host() or self.path != "/stop" or origin not in ("", "http://" + self.headers.get("Host", "")):
            return self.send_error(403)
        self.send(b"ok", "text/plain")
        STOP.set()


def main():
    try:
        srv = Server(("127.0.0.1", PORT), H)
    except OSError:
        if "--no-browser" not in sys.argv:
            webbrowser.open("http://127.0.0.1:%d/" % PORT)  # التجربة شغالة من قبل
        return
    srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    t = threading.Thread(target=camera_loop)
    t.start()
    if "--no-browser" not in sys.argv:
        webbrowser.open("http://127.0.0.1:%d/" % PORT)
    while not STOP.is_set():
        if STATE["err"] and time.time() - SEEN[0] > 20:
            STOP.set()
        time.sleep(0.5)
    t.join(5)
    srv.shutdown()


if __name__ == "__main__":
    main()
