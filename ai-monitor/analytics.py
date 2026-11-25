# -*- coding: utf-8 -*-
"""تحليل كل كاميرا: عد الداخلين والخارجين على خط وهمي، وقت الانتظار في المناطق، المكاتب الفاضية، والمناطق الممنوعة.
كل الإحداثيات نسبية (0 إلى 1) من حجم الصورة — باش الرسم من واجهة المنظومة يمشي مع أي دقة كاميرا."""
import base64
import cv2


def _cross(o, a, b):
    return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])


def _seg_intersect(p1, p2, q1, q2):
    d1, d2 = _cross(q1, q2, p1), _cross(q1, q2, p2)
    d3, d4 = _cross(p1, p2, q1), _cross(p1, p2, q2)
    return (d1 * d2 < 0) and (d3 * d4 < 0)


def _in_poly(pt, poly):
    x, y, inside, n = pt[0], pt[1], False, len(poly)
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / ((y2 - y1) or 1e-9) + x1:
            inside = not inside
    return inside


def thumb(frame, box=None, width=240):
    """صورة مصغرة وحدة للتنبيه (ما يتحفظش أي فيديو)."""
    h, w = frame.shape[:2]
    if box:
        x, y, bw, bh = box
        pad = 0.35
        x0, y0 = max(0, int(x - bw * pad)), max(0, int(y - bh * pad * 0.5))
        x1, y1 = min(w, int(x + bw * (1 + pad))), min(h, int(y + bh * (1 + pad * 0.3)))
        if x1 - x0 > 10 and y1 - y0 > 10:
            frame = frame[y0:y1, x0:x1]
    fh, fw = frame.shape[:2]
    img = cv2.resize(frame, (width, max(1, int(fh * width / fw))))
    ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 70])
    return "data:image/jpeg;base64," + base64.b64encode(buf).decode() if ok else None


class CamAnalytics:
    def __init__(self, cam, th):
        self.cam = cam
        self.th = th
        self.lines = cam.get("lines", [])
        self.zones = cam.get("zones", [])
        self.delta = {ln["id"]: {"in": 0, "out": 0} for ln in self.lines}
        self.crossed = {}       # (track, line) -> وقت آخر عبور (منع العد المكرر)
        self.enter = {}         # (zone, track) -> وقت الدخول للمنطقة
        self.wait_alerted = set()
        self.occupied = {}      # zone -> آخر وقت فيه حد
        self.desk_alerted = set()
        self.forbid_last = {}
        self.stats = {}
        self.people = 0

    def step(self, tracks, frame, ts):
        h, w = frame.shape[:2]
        alerts = []
        self.people = len(tracks)
        foot = {t.id: (t.foot[0] / w, t.foot[1] / h) for t in tracks}
        prev = {t.id: (t.prev_foot[0] / w, t.prev_foot[1] / h) for t in tracks if t.prev_foot}
        # 1) عبور الخط (داخل / خارج)
        for ln in self.lines:
            a, b = ln["a"], ln["b"]
            for t in tracks:
                if t.id not in prev:
                    continue
                p0, p1 = prev[t.id], foot[t.id]
                if not _seg_intersect(p0, p1, a, b):
                    continue
                key = (t.id, ln["id"])
                if ts - self.crossed.get(key, 0) < 3:
                    continue
                self.crossed[key] = ts
                into = _cross(a, b, p0) < 0 < _cross(a, b, p1)
                if ln.get("flip"):
                    into = not into
                self.delta[ln["id"]]["in" if into else "out"] += 1
        # 2) المناطق
        for z in self.zones:
            zid, ztype, poly = z["id"], z.get("type", "wait"), z.get("poly", [])
            if len(poly) < 3:
                continue
            inside = [t for t in tracks if _in_poly(foot[t.id], poly)]
            st = self.stats.setdefault(zid, {"count": 0, "maxWait": 0, "emptyFor": 0})
            st["count"] = len(inside)
            limit = float(z.get("limitMin") or self.th.get(ztype + "Min") or 15) * 60
            if ztype == "wait":
                ids = {t.id for t in inside}
                for t in inside:
                    self.enter.setdefault((zid, t.id), ts)
                for k in [k for k in self.enter if k[0] == zid and k[1] not in ids]:
                    self.enter.pop(k, None)
                waits = [(ts - self.enter[(zid, t.id)], t) for t in inside]
                st["maxWait"] = int(max([x[0] for x in waits], default=0))
                for dw, t in waits:
                    if dw > limit and (zid, t.id) not in self.wait_alerted:
                        self.wait_alerted.add((zid, t.id))
                        alerts.append({"type": "wait", "zone": zid, "level": "warn", "msg": f"انتظار طويل في {z.get('name', zid)}: {int(dw // 60)} دقيقة", "thumb": thumb(frame, t.box)})
            elif ztype == "desk":
                if inside:
                    self.occupied[zid] = ts
                    self.desk_alerted.discard(zid)
                last = self.occupied.setdefault(zid, ts)
                st["emptyFor"] = int(ts - last)
                if ts - last > limit and zid not in self.desk_alerted:
                    self.desk_alerted.add(zid)
                    xs, ys = [p[0] for p in poly], [p[1] for p in poly]
                    alerts.append({"type": "desk", "zone": zid, "level": "warn", "msg": f"المكتب فاضي: {z.get('name', zid)} — من {int((ts - last) // 60)} دقيقة", "thumb": thumb(frame, [min(xs) * w, min(ys) * h, (max(xs) - min(xs)) * w, (max(ys) - min(ys)) * h])})
            elif ztype == "forbidden":
                if inside and ts - self.forbid_last.get(zid, 0) > float(self.th.get("forbidCooldownSec") or 120):
                    self.forbid_last[zid] = ts
                    alerts.append({"type": "forbidden", "zone": zid, "level": "danger", "msg": f"دخول منطقة ممنوعة: {z.get('name', zid)} ({len(inside)} شخص)", "thumb": thumb(frame, inside[0].box)})
        # تنظيف ذاكرة العبور القديمة
        if len(self.crossed) > 2000:
            self.crossed = {k: v for k, v in self.crossed.items() if ts - v < 60}
        return alerts

    def report(self):
        out = {"lines": self.delta, "zones": self.stats, "people": self.people}
        self.delta = {ln["id"]: {"in": 0, "out": 0} for ln in self.lines}
        return out
