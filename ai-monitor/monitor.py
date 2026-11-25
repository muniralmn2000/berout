# -*- coding: utf-8 -*-
"""خدمة المراقبة الذكية — مستشفى بيروت
تقرا بث الكاميرات (RTSP) أو ملف فيديو للتجربة، وتكشف الأشخاص فريم كل ثانية، وتبعت للمنظومة أحداث وأرقام بس (ما يتحفظ أي فيديو).
التشغيل:  python monitor.py        (الإعدادات: ملف .env فيه HOSP_URL و MONITOR_TOKEN — والباقي كله من شاشة المنظومة)"""
import base64
import hashlib
import json
import logging
import logging.handlers
import os
import signal
import sys
import threading
import time
from datetime import datetime

os.environ.setdefault("OPENCV_FFMPEG_CAPTURE_OPTIONS", "rtsp_transport;tcp|stimeout;7000000")
for _s in (sys.stdout, sys.stderr):  # الكتابة العربية في سجل ويندوز
    try:
        _s.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
import cv2  # noqa: E402

from analytics import CamAnalytics  # noqa: E402
from client import Api  # noqa: E402
from detector import PersonDetector  # noqa: E402
from tracker import Tracker  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))


def load_env():
    env = {}
    p = os.path.join(HERE, ".env")
    if os.path.exists(p):
        for line in open(p, encoding="utf-8"):
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                env[k.strip()] = v.strip().strip('"')
    env.update({k: v for k, v in os.environ.items() if k in ("HOSP_URL", "MONITOR_TOKEN", "MODEL_PATH", "CPU_THREADS", "LOG_DIR")})
    return env


ENV = load_env()
LOG_DIR = ENV.get("LOG_DIR") or os.path.join(HERE, "logs")
os.makedirs(LOG_DIR, exist_ok=True)
log = logging.getLogger("monitor")
log.setLevel(logging.INFO)
_fmt = logging.Formatter("%(asctime)s %(levelname)s %(message)s")
for h in (logging.StreamHandler(sys.stdout), logging.handlers.RotatingFileHandler(os.path.join(LOG_DIR, "monitor.log"), maxBytes=5_000_000, backupCount=5, encoding="utf-8")):
    h.setFormatter(_fmt)
    log.addHandler(h)

STOP = threading.Event()
DET_LOCK = threading.Lock()


def b64jpeg(frame, width=None, q=75):
    if width and frame.shape[1] > width:
        frame = cv2.resize(frame, (width, int(frame.shape[0] * width / frame.shape[1])))
    ok, buf = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, q])
    return "data:image/jpeg;base64," + base64.b64encode(buf).decode() if ok else None


class Source:
    """قارئ البث: يقرا باستمرار ويخلي آخر فريم جاهز (باش ما يتأخرش البث). يعيد الاتصال وحده لو انقطع."""

    def __init__(self, cam, demo_file):
        self.cam = cam
        url = (cam.get("url") or "").strip()
        self.file = demo_file if url in ("", "demo") else (url if os.path.exists(url) else None)
        self.url = self.file or url
        self.frame, self.ts, self.ok = None, 0, False
        self.err = ""
        self.lock = threading.Lock()
        self.stop = threading.Event()
        self.t = threading.Thread(target=self.run, daemon=True, name="src-" + str(cam.get("id")))
        self.t.start()

    def run(self):
        backoff = 2
        while not self.stop.is_set() and not STOP.is_set():
            cap = cv2.VideoCapture(self.url, cv2.CAP_FFMPEG)
            if not cap.isOpened():
                self.ok, self.err = False, "ما قدرناش نفتحوا البث"
                log.warning("الكاميرا %s: ما انفتحتش — إعادة المحاولة بعد %ss", self.cam.get("name"), backoff)
                cap.release()
                self.stop.wait(backoff)
                backoff = min(30, backoff * 2)
                continue
            backoff = 2
            fps = cap.get(cv2.CAP_PROP_FPS) or 10
            fails = 0
            log.info("الكاميرا %s: متصلة (%s)", self.cam.get("name"), "ملف تجربة" if self.file else "بث مباشر")
            while not self.stop.is_set() and not STOP.is_set():
                ok, f = cap.read()
                if not ok:
                    if self.file:  # ملف التجربة: نعيده من الأول
                        cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                        continue
                    fails += 1
                    if fails > 25:
                        self.ok, self.err = False, "انقطع البث"
                        log.warning("الكاميرا %s: انقطع البث — نعيدوا الاتصال", self.cam.get("name"))
                        break
                    time.sleep(0.2)
                    continue
                fails = 0
                with self.lock:
                    self.frame, self.ts, self.ok, self.err = f, time.time(), True, ""
                if self.file:
                    time.sleep(1.0 / max(1, min(60, fps)))  # الملف يمشي بسرعته الطبيعية كأنه بث
            cap.release()

    def latest(self):
        with self.lock:
            return self.frame, self.ts

    def close(self):
        self.stop.set()


class Worker(threading.Thread):
    def __init__(self, cam, cfg, api, det):
        super().__init__(daemon=True, name="cam-" + str(cam["id"]))
        self.cam, self.cfg, self.api, self.det = cam, cfg, api, det
        self.stop = threading.Event()
        self.src = Source(cam, os.path.join(HERE, cfg.get("demoFile") or "samples/vtest.avi"))
        self.tracker = Tracker()
        self.an = CamAnalytics(cam, cfg.get("thresholds", {}))
        self.pending = []
        self.done = 0
        self.last_snap = 0
        self.snap_req = cam.get("snapReq") or 0

    def run(self):
        fps = float(self.cam.get("fps") or self.cfg.get("fps") or 1)
        period, report_every = 1.0 / max(0.2, fps), float(self.cfg.get("reportSec") or 10)
        last_proc, last_rep, last_ts, n = 0, time.time(), 0, 0
        while not self.stop.is_set() and not STOP.is_set():
            now = time.time()
            if now - last_proc >= period:
                last_proc = now
                frame, ts = self.src.latest()
                if frame is not None and ts > last_ts:
                    last_ts = ts
                    try:
                        with DET_LOCK:
                            dets = self.det(frame)
                        tracks = self.tracker.update(dets, now)
                        self.pending += self.an.step(tracks, frame, now)
                        n += 1
                        if now - self.last_snap > float(self.cfg.get("snapshotSec") or 300) or self.snap_req:
                            self.snapshot(frame)
                    except Exception as e:  # أي خطأ في فريم ما يوقفش الخدمة
                        log.exception("الكاميرا %s: خطأ في المعالجة: %s", self.cam.get("name"), e)
            if now - last_rep >= report_every:
                self.report(n / max(0.001, now - last_rep))
                last_rep, n = now, 0
            self.stop.wait(0.05)
        self.src.close()

    def snapshot(self, frame):
        self.last_snap, self.snap_req = time.time(), 0
        try:
            self.api.snapshot(self.cam["id"], b64jpeg(frame, 1280, 80), frame.shape[1], frame.shape[0])
        except Exception as e:
            log.warning("الكاميرا %s: ما انبعتتش الصورة الثابتة: %s", self.cam.get("name"), e)

    def report(self, fps):
        frame, ts = self.src.latest()
        rep = self.an.report()
        payload = {"cam": self.cam["id"], "ts": time.time(), "ok": self.src.ok and ts > time.time() - 20, "err": self.src.err, "fps": round(fps, 2),
                   "lastFrame": ts, "people": rep["people"], "lines": rep["lines"], "zones": rep["zones"], "alerts": self.pending[:20]}
        try:
            r = self.api.ingest(payload)
            self.pending = self.pending[20:]
            if r.get("snapReq"):
                self.snap_req = 1
        except Exception as e:
            # المنظومة مش متاحة: نخلّوا التنبيهات للمرة الجاية (بحد أقصى) والأرقام ترجع تتجمع
            for k, v in rep["lines"].items():
                self.an.delta.setdefault(k, {"in": 0, "out": 0})
                self.an.delta[k]["in"] += v["in"]
                self.an.delta[k]["out"] += v["out"]
            self.pending = self.pending[-100:]
            log.warning("ما قدرناش نبعتوا للمنظومة: %s", e)

    def close(self):
        self.stop.set()


def cam_key(c, cfg):
    return hashlib.sha1(json.dumps([c, cfg.get("thresholds"), cfg.get("fps"), cfg.get("demoFile")], sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def main():
    base, token = ENV.get("HOSP_URL"), ENV.get("MONITOR_TOKEN")
    if not base or not token:
        log.error("لازم ملف .env فيه HOSP_URL و MONITOR_TOKEN (من شاشة الكاميرات في المنظومة)")
        sys.exit(2)
    api = Api(base, token)
    model = ENV.get("MODEL_PATH") or os.path.join(HERE, "models", "yolox_nano.onnx")
    if not os.path.exists(model):
        log.error("الموديل مش موجود: %s — شغّل: python download_model.py", model)
        sys.exit(2)
    det = PersonDetector(model, threads=int(ENV.get("CPU_THREADS") or 2))
    log.info("خدمة المراقبة بدت — %s", base)
    workers, keys, started, cfg = {}, {}, time.time(), {}
    signal.signal(signal.SIGTERM, lambda *_: STOP.set())
    signal.signal(signal.SIGINT, lambda *_: STOP.set())
    next_cfg = 0
    while not STOP.is_set():
        if time.time() >= next_cfg:
            next_cfg = time.time() + 30
            try:
                cfg = api.config()
            except Exception as e:
                log.warning("ما قدرناش نجيبوا الإعدادات من المنظومة: %s", e)
            cams = {c["id"]: c for c in cfg.get("cameras", []) if c.get("enabled", True)}
            for cid in list(workers):
                if cid not in cams or keys[cid] != cam_key(cams[cid], cfg):
                    workers.pop(cid).close()
                    keys.pop(cid, None)
                    log.info("الكاميرا %s: اتوقفت/اتغيرت إعداداتها", cid)
            for cid, c in cams.items():
                if cid not in workers:
                    w = Worker(c, cfg, api, det)
                    workers[cid], keys[cid] = w, cam_key(c, cfg)
                    w.start()
                elif c.get("snapReq") and c["snapReq"] != workers[cid].cam.get("snapReq"):
                    workers[cid].cam["snapReq"] = c["snapReq"]
                    workers[cid].snap_req = 1
        # إعادة تشغيل يومية (الساعة من الإعدادات، افتراضي 4 فجراً) — المشغّل (Docker/systemd) يرجعها وحده
        rh = int(cfg.get("restartHour", 4)) if cfg else 4
        now = datetime.now()
        if now.hour == rh and now.minute < 5 and time.time() - started > 3600:
            log.info("إعادة التشغيل اليومية")
            break
        STOP.wait(1)
    STOP.set()
    for w in workers.values():
        w.close()
    time.sleep(1)
    log.info("الخدمة وقفت")


if __name__ == "__main__":
    main()
