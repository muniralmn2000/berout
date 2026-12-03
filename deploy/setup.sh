#!/usr/bin/env bash
# تجهيز سيرفر سحابي (Ubuntu 22.04/24.04) لمنظومة مستشفى بيروت — يتشغّل مرة وحدة كـ root
#   sudo bash setup.sh app.beiruthospital21.com      ← بدومين
#   sudo bash setup.sh                               ← بدون دومين: رابط مجاني <IP>.sslip.io (https حقيقي)
# يركّب: Node.js 22، وCaddy (شهادة https مجانية وتلقائية من Let's Encrypt)، وخدمة systemd تشغّل المنظومة ديما،
# وجدار حماية (22 و80 و443 بس)، ونسخة احتياطية يومية. الكود يكون في /opt/hosp والبيانات في /var/lib/hosp
set -euo pipefail
DOMAIN="${1:-}"
if [ -z "$DOMAIN" ]; then IP=$(curl -fsS4 https://api.ipify.org || curl -fsS4 https://ifconfig.me); DOMAIN="${IP//./-}.sslip.io"; echo "== بدون دومين: الرابط هو https://$DOMAIN"; fi
APP=/opt/hosp; DATA=/var/lib/hosp

echo "== 1) التحديثات والأدوات"
apt-get update -y && apt-get install -y curl ca-certificates gnupg ufw debian-keyring debian-archive-keyring apt-transport-https sqlite3

echo "== 2) Node.js 22"
if ! command -v node >/dev/null || ! node -v | grep -q '^v22'; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt-get install -y nodejs
fi
node -v

echo "== 3) Caddy (https تلقائي)"
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y && apt-get install -y caddy
fi

echo "== 4) مستخدم الخدمة والمجلدات"
id hosp >/dev/null 2>&1 || useradd --system --home "$DATA" --shell /usr/sbin/nologin hosp
mkdir -p "$APP" "$DATA" && chown -R hosp:hosp "$DATA" && chmod 750 "$DATA"
[ -d "$APP/server" ] || { echo "⚠ الكود مش موجود في $APP — ارفعه بـ upload.ps1 الأول وعاود"; exit 1; }
chown -R root:hosp "$APP" && chmod -R g+rX "$APP"

echo "== 5) خدمة المنظومة"
cat > /etc/systemd/system/hosp.service <<EOF
[Unit]
Description=Beirut Hospital system
After=network-online.target
Wants=network-online.target

[Service]
User=hosp
Group=hosp
WorkingDirectory=$APP
Environment=PORT=8767
Environment=HOST=127.0.0.1
Environment=HTTPS_PORT=0
Environment=DATA_DIR=$DATA
Environment=PUBLIC_URL=https://$DOMAIN
Environment=TRUST_PROXY=1
Environment=TZ=Africa/Tripoli
ExecStart=/usr/bin/node server/run.js
Restart=always
RestartSec=3
NoNewPrivileges=true
ProtectSystem=full
ReadWritePaths=$DATA

[Install]
WantedBy=multi-user.target
EOF

echo "== 6) Caddy: $DOMAIN ← المنظومة"
cat > /etc/caddy/Caddyfile <<EOF
$DOMAIN {
	encode gzip
	reverse_proxy 127.0.0.1:8767 {
		header_up X-Forwarded-For {remote_host}
		flush_interval -1
	}
	request_body {
		max_size 20MB
	}
}
EOF

echo "== 7) جدار الحماية"
if [ -f /etc/iptables/rules.v4 ] && grep -q 'REJECT' /etc/iptables/rules.v4; then
  # Oracle Cloud: صوره فيها iptables يرفض كل شي — نفتحوا 80 و443 قبل قاعدة الرفض ونحفظوا
  for P in 443 80; do iptables -C INPUT -p tcp --dport $P -m state --state NEW -j ACCEPT 2>/dev/null || iptables -I INPUT 5 -p tcp --dport $P -m state --state NEW -j ACCEPT; done
  netfilter-persistent save || iptables-save > /etc/iptables/rules.v4
  echo "   (Oracle: افتح كمان 80 و443 في Security List متاع الشبكة من لوحة Oracle)"
else
  ufw allow 22/tcp && ufw allow 80/tcp && ufw allow 443/tcp && ufw --force enable
fi

echo "== 8) نسخة احتياطية يومية (3 الصبح) — المنظومة نفسها تعمل نسخها في $DATA/backups"
cat > /etc/cron.d/hosp-backup <<EOF
0 3 * * * hosp sqlite3 $DATA/hospital.db ".backup '$DATA/backups/cloud-\$(date +\%F).db'" && find $DATA/backups -name 'cloud-*.db' -mtime +14 -delete
EOF
mkdir -p "$DATA/backups" && chown hosp:hosp "$DATA/backups"

timedatectl set-timezone Africa/Tripoli || true
systemctl daemon-reload && systemctl enable --now hosp && systemctl restart caddy
sleep 3
systemctl --no-pager --lines=5 status hosp || true
echo
echo "✓ خلصت — افتح: https://$DOMAIN"
echo "  (لو الشهادة ما طلعتش: تأكد إن الدومين $DOMAIN يشاور على IP السيرفر هذا، وبعدها: systemctl restart caddy)"
