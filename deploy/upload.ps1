# رفع المنظومة لسيرفر السحابة (من ويندوز، بمفتاح SSH — بدون كلمات مرور)
#   .\deploy\upload.ps1 -Server 1.2.3.4                    ← الكود بس (التحديثات)
#   .\deploy\upload.ps1 -Server 1.2.3.4 -Data trial        ← الكود + بيانات نسخة التجربة (أول مرة)
#   .\deploy\upload.ps1 -Server 1.2.3.4 -Data real         ← الكود + البيانات الأصلية (data\hospital.db)
param([Parameter(Mandatory = $true)][string]$Server, [string]$User = 'ubuntu', [ValidateSet('', 'trial', 'real')][string]$Data = '', [string]$Key = "$env:USERPROFILE\.ssh\beirut_cloud")
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$ssh = @('-i', $Key, '-o', 'StrictHostKeyChecking=accept-new')
$sudo = if ($User -eq 'root') { '' } else { 'sudo ' } # Oracle/Ubuntu: المستخدم ubuntu والأوامر بـ sudo
$tmp = Join-Path $env:TEMP 'hosp-upload'; Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue; New-Item -ItemType Directory $tmp | Out-Null

Write-Host '== تجهيز الكود (بدون البيانات والملفات الخاصة)'
$pkg = Join-Path $tmp 'hosp.tar.gz'
tar -czf $pkg -C $root --exclude=data --exclude=website --exclude=.git --exclude=node_modules --exclude='*.mp4' --exclude='حسابات-الأقسام.*' server demo tools deploy
scp @ssh $pkg "${User}@${Server}:/tmp/hosp.tar.gz"
ssh @ssh "${User}@${Server}" "${sudo}mkdir -p /opt/hosp && ${sudo}tar -xzf /tmp/hosp.tar.gz -C /opt/hosp && rm /tmp/hosp.tar.gz && (id hosp >/dev/null 2>&1 && ${sudo}chown -R root:hosp /opt/hosp && ${sudo}chmod -R g+rX /opt/hosp || true)"

if ($Data) {
  $src = if ($Data -eq 'trial') { Join-Path $root 'data\trial' } else { Join-Path $root 'data' }
  Write-Host "== رفع البيانات ($Data) — نسخة متسقة من قاعدة البيانات"
  $db = Join-Path $tmp 'hospital.db'
  node (Join-Path $root 'deploy\snapshot.js') (Join-Path $src 'hospital.db') $db; if ($LASTEXITCODE) { throw 'ما قدرناش ناخذوا نسخة من قاعدة البيانات' }
  $dpk = Join-Path $tmp 'data.tar.gz'
  $items = @('hospital.db') + (@('scans', 'selfies', 'reports') | Where-Object { Test-Path (Join-Path $src $_) })
  foreach ($d in $items | Where-Object { $_ -ne 'hospital.db' }) { Copy-Item -Recurse (Join-Path $src $d) (Join-Path $tmp $d) }
  tar -czf $dpk -C $tmp $items
  scp @ssh $dpk "${User}@${Server}:/tmp/hosp-data.tar.gz"
  ssh @ssh "${User}@${Server}" "${sudo}systemctl stop hosp 2>/dev/null; ${sudo}mkdir -p /var/lib/hosp && ${sudo}tar -xzf /tmp/hosp-data.tar.gz -C /var/lib/hosp && rm /tmp/hosp-data.tar.gz && (id hosp >/dev/null 2>&1 && ${sudo}chown -R hosp:hosp /var/lib/hosp || true)"
}
Write-Host '== إعادة تشغيل المنظومة'
ssh @ssh "${User}@${Server}" "${sudo}systemctl restart hosp 2>/dev/null && ${sudo}systemctl --no-pager --lines=3 status hosp || echo 'الخدمة لسه ما تركّبتش — شغّل: sudo bash /opt/hosp/deploy/setup.sh'"
Remove-Item -Recurse -Force $tmp
Write-Host '✓ تم'
