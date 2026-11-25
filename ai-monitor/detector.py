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

    def __call__(self, img):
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
        m = score > self.conf
        o, score = o[m], score[m]
        if not len(o):
            return []
        b = np.empty((len(o), 4), np.float32)
        b[:, 0] = (o[:, 0] - o[:, 2] / 2) / r
        b[:, 1] = (o[:, 1] - o[:, 3] / 2) / r
        b[:, 2] = o[:, 2] / r
        b[:, 3] = o[:, 3] / r
        idx = cv2.dnn.NMSBoxes(b.tolist(), score.tolist(), self.conf, self.nms)
        return [[float(v) for v in b[i]] + [float(score[i])] for i in np.array(idx).flatten()]
