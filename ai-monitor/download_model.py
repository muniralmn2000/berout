# -*- coding: utf-8 -*-
"""تنزيل موديلات كشف الأشخاص YOLOX (رخصة Apache-2.0) من صفحة YOLOX الرسمية على GitHub، مع التحقق من البصمة.
tiny هو الأدق (المستعمل)، و nano الأصغر (احتياط للأجهزة الضعيفة)."""
import hashlib
import os
import sys
import urllib.request

BASE = "https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/"
MODELS = {
    "yolox_tiny.onnx": "427cc366d34e27ff7a03e2899b5e3671425c262ea2291f88bb942bc1cc70b0f7",
    "yolox_nano.onnx": "c789161ed43c8269fcd4e67c67eeeb4e80c622da2eb296a20bc6007bd18a0b7d",
}
DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "models")


def sha(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    os.makedirs(DIR, exist_ok=True)
    for name, want in MODELS.items():
        out = os.path.join(DIR, name)
        if os.path.exists(out) and sha(out) == want:
            print("الموديل موجود وسليم:", out)
            continue
        print("تنزيل الموديل…", BASE + name)
        urllib.request.urlretrieve(BASE + name, out + ".part")
        if sha(out + ".part") != want:
            os.remove(out + ".part")
            print("خطأ: الملف اللي نزل مش مطابق — جرّب مرة ثانية")
            sys.exit(1)
        os.replace(out + ".part", out)
        print("تم ✓", out)
