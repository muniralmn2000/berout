# -*- coding: utf-8 -*-
"""كشف الأشخاص بموديل YOLOX-Nano (رخصة Apache-2.0) عبر ONNX Runtime (رخصة MIT) — يشتغل على المعالج العادي CPU."""
import numpy as np
import cv2
import onnxruntime as ort


class PersonDetector:
    def __init__(self, model_path, conf=0.35, nms=0.45, threads=2):
        so = ort.SessionOptions()
        so.intra_op_num_threads = max(1, int(threads))
        so.inter_op_num_threads = 1
        self.sess = ort.InferenceSession(model_path, so, providers=["CPUExecutionProvider"])
        inp = self.sess.get_inputs()[0]
        self.inp = inp.name
        _, _, self.h, self.w = inp.shape
        self.conf, self.nms = conf, nms
        # شبكة المراكز لفك مخرجات YOLOX (strides 8/16/32)
        grids, strides = [], []
        for st in (8, 16, 32):
            hs, ws = self.h // st, self.w // st
            xv, yv = np.meshgrid(np.arange(ws), np.arange(hs))
            g = np.stack((xv, yv), 2).reshape(1, -1, 2)
            grids.append(g)
            strides.append(np.full((1, g.shape[1], 1), st))
        self.grids = np.concatenate(grids, 1).astype(np.float32)
        self.strides = np.concatenate(strides, 1).astype(np.float32)

    def tiled(self, img, conf=0.34):
        """للأشخاص البعاد والمتزاحمين: الصورة كاملة + نصفين مكبّرين، وبعدين ندمجوا المكرر."""
        h, w = img.shape[:2]
        out = self(img, conf)
        n = 0.62
        parts = [(0, 0, w, int(h * n)), (0, h - int(h * n), w, int(h * n))] if h >= w else [(0, 0, int(w * n), h), (w - int(w * n), 0, int(w * n), h)]
        for x0, y0, tw, th in parts:
            out += [[x + x0, y + y0, bw, bh, s] for x, y, bw, bh, s in self(img[y0:y0 + th, x0:x0 + tw], conf)]
        if not out:
            return []
        idx = cv2.dnn.NMSBoxes([o[:4] for o in out], [o[4] for o in out], conf, self.nms)
        keep = []
        for i in sorted(np.array(idx).flatten(), key=lambda i: -out[i][2] * out[i][3]):
            x, y, bw, bh, _ = out[i]
            # نص شخص (مقصوص عند حدود الجزء) داخل مربع أكبر = نفس الشخص
            inside = lambda k: max(0, min(x + bw, k[0] + k[2]) - max(x, k[0])) * max(0, min(y + bh, k[1] + k[3]) - max(y, k[1])) / max(1.0, bw * bh)
            if not any(inside(k) > 0.8 for k in keep):
                keep.append(out[i])
        return keep

    def __call__(self, img, conf=None):
        """يرجع قائمة [x, y, w, h, score] بإحداثيات الصورة الأصلية — للأشخاص بس."""
        ih, iw = img.shape[:2]
        r = min(self.h / ih, self.w / iw)
        pad = np.full((self.h, self.w, 3), 114, np.uint8)
        rs = cv2.resize(img, (int(iw * r), int(ih * r)), interpolation=cv2.INTER_LINEAR)
        pad[: rs.shape[0], : rs.shape[1]] = rs
        x = pad.transpose(2, 0, 1)[None].astype(np.float32)
        out = self.sess.run(None, {self.inp: x})[0]
        out[..., :2] = (out[..., :2] + self.grids) * self.strides
        out[..., 2:4] = np.exp(out[..., 2:4]) * self.strides
        o = out[0]
        score = o[:, 4] * o[:, 5]  # الفئة 0 = شخص
        conf = conf or self.conf
        m = score > conf
        o, score = o[m], score[m]
        if not len(o):
            return []
        b = np.empty((len(o), 4), np.float32)
        b[:, 0] = (o[:, 0] - o[:, 2] / 2) / r
        b[:, 1] = (o[:, 1] - o[:, 3] / 2) / r
        b[:, 2] = o[:, 2] / r
        b[:, 3] = o[:, 3] / r
        idx = cv2.dnn.NMSBoxes(b.tolist(), score.tolist(), conf, self.nms)
        return [[float(v) for v in b[i]] + [float(score[i])] for i in np.array(idx).flatten()]
