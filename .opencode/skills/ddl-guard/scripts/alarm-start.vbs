' DDL Guard - start alarm.mjs at logon.
' Runs hidden (window style 0) and does not wait (False), so the logon
' script never blocks. Keep this file pure ASCII.

Dim sh, home
Set sh = CreateObject("WScript.Shell")
home = sh.ExpandEnvironmentStrings("%USERPROFILE%")
sh.CurrentDirectory = home & "\DeepWorks"
sh.Run """" & home & "\AppData\Local\Author Software\nvm\.nodejs\node.exe"" """ & home & "\DeepWorks\.opencode\skills\ddl-guard\scripts\alarm.mjs""", 0, False
