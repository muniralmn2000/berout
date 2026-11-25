' يشغّل خدمة المراقبة في الخلفية بدون نافذة (ضيفه لـ shell:startup باش يبدأ مع تشغيل الجهاز)
Set sh = CreateObject("WScript.Shell")
Set fs = CreateObject("Scripting.FileSystemObject")
dir = fs.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = dir
sh.Run """" & dir & "\run-windows.bat""", 0, False
