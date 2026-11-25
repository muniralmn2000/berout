# -*- coding: utf-8 -*-
"""تنزيل موديل كشف الأشخاص YOLOX-Nano (رخصة Apache-2.0) من صفحة YOLOX الرسمية على GitHub، مع التحقق من البصمة."""
import hashlib
import os
import sys
import urllib.request

URL = "https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_nano.onnx"
SHA256 = "c789161ed43c8269fcd4e67c67eeeb4e80c622da2eb296a20bc6007bd18a0b7d"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "models", "yolox_nano.onnx")


def sha(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


if __name__ == "__main__":
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    if os.path.exists(OUT) and sha(OUT) == SHA256:
        print("الموديل موجود وسليم:", OUT)
        sys.exit(0)
    print("تنزيل الموديل…", URL)
    urllib.request.urlretrieve(URL, OUT + ".part")
    if sha(OUT + ".part") != SHA256:
        os.remove(OUT + ".part")
        print("خطأ: الملف اللي نزل مش مطابق — جرّب مرة ثانية")
        sys.exit(1)
    os.replace(OUT + ".part", OUT)
    print("تم ✓", OUT)
