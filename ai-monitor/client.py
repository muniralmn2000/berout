# -*- coding: utf-8 -*-
"""الاتصال بالمنظومة (بدون مكتبات إضافية). كل الإعدادات تجي من المنظومة نفسها."""
import json
import ssl
import urllib.request


class Api:
    def __init__(self, base, token, timeout=15, insecure_tls=True):
        # ويندوز يجرّب localhost على IPv6 أول ويضيّع ثانيتين في كل طلب (المنظومة تسمع على IPv4)
        self.base = base.rstrip("/").replace("//localhost", "//127.0.0.1")
        self.token = token
        self.timeout = timeout
        # شهادة داخلية على شبكة المستشفى — نقبلها (الاتصال داخل نفس السيرفر أو الشبكة)
        self.ctx = ssl._create_unverified_context() if insecure_tls else None

    def _req(self, method, path, body=None):
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(self.base + path, data=data, method=method, headers={"Content-Type": "application/json", "X-Monitor-Token": self.token})
        with urllib.request.urlopen(req, timeout=self.timeout, context=self.ctx) as r:
            return json.loads(r.read().decode() or "{}")

    def config(self):
        return self._req("GET", "/api/monitor/config")

    def ingest(self, payload):
        return self._req("POST", "/api/monitor/ingest", payload)

    def phone_frame(self):
        return self._req("GET", "/api/monitor/frame")

    def phone_view(self, jpeg_b64, people, in_zone, shapes=None):
        return self._req("POST", "/api/monitor/view", dict({"jpeg": jpeg_b64, "people": people, "inZone": in_zone}, **(shapes or {})))

    def snapshot(self, cam, jpeg_b64, w, h):
        return self._req("POST", "/api/monitor/snapshot", {"cam": cam, "jpeg": jpeg_b64, "w": w, "h": h})
