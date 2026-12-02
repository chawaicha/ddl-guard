' DDL Guard - 隐藏启动器
' 用 wscript 拉起 PowerShell，窗口样式 0 = 完全不显示，也不会有黑框一闪。
' 用法：wscript.exe clipd.vbs <clipd.ps1 的完整路径> <轮询间隔毫秒>

Dim shell, scriptPath, intervalMs, cmd

Set shell = CreateObject("WScript.Shell")

If WScript.Arguments.Count < 1 Then
  WScript.Quit 1
End If

scriptPath = WScript.Arguments(0)
intervalMs = "400"
If WScript.Arguments.Count >= 2 Then
  intervalMs = WScript.Arguments(1)
End If

cmd = "powershell.exe -NoProfile -NonInteractive -STA -ExecutionPolicy Bypass -File """ & scriptPath & """ -IntervalMs " & intervalMs
shell.Run cmd, 0, False
