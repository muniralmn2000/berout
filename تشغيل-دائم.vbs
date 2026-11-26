' يشغّل سيرفر منظومة مستشفى بيروت في الخلفية بدون نافذة — يفضل شغال لين تطفي الجهاز
' على هذا الجهاز: http://localhost:8767  — ومن باقي أجهزة المستشفى: http://<IP هذا الجهاز>:8767
Set sh = CreateObject("WScript.Shell")
Set fs = CreateObject("Scripting.FileSystemObject")
dir = fs.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = dir
sh.Run "node """ & dir & "\server\run.js""", 0, False
