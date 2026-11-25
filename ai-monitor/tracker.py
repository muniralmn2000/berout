# -*- coding: utf-8 -*-
"""تتبع بسيط بأسلوب ByteTrack (كود مكتوب لهذي المنظومة — بدون مكتبات برخص مقيّدة):
مرحلتين ربط: الكشوفات العالية الثقة أولاً، وبعدها المنخفضة للمسارات اللي ما اترتبطتش.
مناسب لمعالجة فريم كل ثانية: يجمع IoU مع قرب المراكز، ويتوقع الحركة بسرعة ثابتة."""
import itertools


def iou(a, b):
    ax2, ay2, bx2, by2 = a[0] + a[2], a[1] + a[3], b[0] + b[2], b[1] + b[3]
    iw = max(0.0, min(ax2, bx2) - max(a[0], b[0]))
    ih = max(0.0, min(ay2, by2) - max(a[1], b[1]))
    inter = iw * ih
    u = a[2] * a[3] + b[2] * b[3] - inter
    return inter / u if u > 0 else 0.0


class Track:
    _ids = itertools.count(1)

    def __init__(self, box, score, ts):
        self.id = next(Track._ids)
        self.box = box
        self.score = score
        self.vx = self.vy = 0.0
        self.first = ts
        self.last = ts
        self.miss = 0
        self.hits = 1
        self.prev_foot = None

    @property
    def foot(self):  # نقطة القدمين (منتصف أسفل الصندوق)
        return (self.box[0] + self.box[2] / 2, self.box[1] + self.box[3])

    def predicted(self):
        x, y, w, h = self.box
        return [x + self.vx, y + self.vy, w, h]

    def update(self, box, score, ts):
        self.prev_foot = self.foot
        ocx, ocy = self.box[0] + self.box[2] / 2, self.box[1] + self.box[3] / 2
        ncx, ncy = box[0] + box[2] / 2, box[1] + box[3] / 2
        self.vx = 0.6 * (ncx - ocx) + 0.4 * self.vx
        self.vy = 0.6 * (ncy - ocy) + 0.4 * self.vy
        self.box, self.score, self.last = box, score, ts
        self.miss = 0
        self.hits += 1


class Tracker:
    def __init__(self, high=0.5, low=0.25, max_miss=3, dist_k=0.9):
        self.high, self.low, self.max_miss, self.dist_k = high, low, max_miss, dist_k
        self.tracks = []

    def _cost(self, t, d):
        p = t.predicted()
        ov = iou(p, d)
        pcx, pcy = p[0] + p[2] / 2, p[1] + p[3] / 2
        dcx, dcy = d[0] + d[2] / 2, d[1] + d[3] / 2
        dist = ((pcx - dcx) ** 2 + (pcy - dcy) ** 2) ** 0.5 / max(1.0, (p[3] + d[3]) / 2)
        if ov <= 0 and dist > self.dist_k:
            return None
        return (1 - ov) + 0.5 * dist

    def _match(self, tracks, dets):
        pairs = []
        for i, t in enumerate(tracks):
            for j, d in enumerate(dets):
                c = self._cost(t, d)
                if c is not None:
                    pairs.append((c, i, j))
        pairs.sort()
        ti, dj, out = set(), set(), []
        for c, i, j in pairs:
            if i in ti or j in dj:
                continue
            ti.add(i)
            dj.add(j)
            out.append((i, j))
        return out, [i for i in range(len(tracks)) if i not in ti], [j for j in range(len(dets)) if j not in dj]

    def update(self, dets, ts):
        hi = [d for d in dets if d[4] >= self.high]
        lo = [d for d in dets if self.low <= d[4] < self.high]
        m, ut, ud = self._match(self.tracks, hi)
        for i, j in m:
            self.tracks[i].update(hi[j][:4], hi[j][4], ts)
        rest = [self.tracks[i] for i in ut]
        m2, ut2, _ = self._match(rest, lo)
        for i, j in m2:
            rest[i].update(lo[j][:4], lo[j][4], ts)
        for i in ut2:
            rest[i].miss += 1
        for j in ud:
            self.tracks.append(Track(hi[j][:4], hi[j][4], ts))
        self.tracks = [t for t in self.tracks if t.miss <= self.max_miss]
        return [t for t in self.tracks if t.miss == 0]
