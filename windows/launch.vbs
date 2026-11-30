' InTouch: starts the local server without a console window.
' Argument /nobrowser: restart after an update without opening a new window.
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
extra = ""
If WScript.Arguments.Count > 0 Then
  If LCase(WScript.Arguments(0)) = "/nobrowser" Then extra = " -NoBrowser"
End If
cmd = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File " & Chr(34) & dir & "\server.ps1" & Chr(34) & " -Hidden" & extra
CreateObject("WScript.Shell").Run cmd, 0, False
