// نسخة متسقة من قاعدة البيانات (حتى والمنظومة شغالة) — يستعملها upload.ps1
//   node deploy/snapshot.js <من hospital.db> <لـ ملف جديد>
'use strict';
process.removeAllListeners('warning');
const { DatabaseSync } = require('node:sqlite'), fs = require('fs');
const [src, dst] = process.argv.slice(2);
if (!src || !dst || !fs.existsSync(src)) { console.error('الاستعمال: node deploy/snapshot.js <hospital.db> <نسخة.db>'); process.exit(1); }
fs.rmSync(dst, { force: true });
new DatabaseSync(src).exec("VACUUM INTO '" + dst.split('\\').join('/').replace(/'/g, "''") + "'");
console.log('✓ نسخة: ' + dst + ' (' + Math.round(fs.statSync(dst).size / 1024) + ' KB)');
