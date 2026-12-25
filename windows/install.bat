<# : batch portion - cmd runs only these lines, PowerShell skips them as a comment
@echo off
powershell -NoProfile -ExecutionPolicy Bypass -Command "$f='%~f0'; Invoke-Expression ([IO.File]::ReadAllText($f, [Text.Encoding]::UTF8))"
if errorlevel 1 pause
exit /b
#>

# ---------- Установка InTouch для Windows ----------
# Скачивает приложение в %LOCALAPPDATA%\SvetISet, создаёт иконку на рабочем столе
# и в меню «Пуск», затем запускает приложение. Повторный запуск = обновление.

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try { $Host.UI.RawUI.WindowTitle = 'Установка: InTouch' } catch {}

$RepoZip = 'https://github.com/rttemka31/InTouch/archive/refs/heads/ccr-488f9c57-o3ple6.zip'
$Dest = Join-Path $env:LOCALAPPDATA 'SvetISet'
$App = Join-Path $Dest 'app'

Write-Host ''
Write-Host '  InTouch — установка' -ForegroundColor Yellow
Write-Host ''

try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

  Write-Host '  1/3  Скачиваю приложение...'
  $tmp = Join-Path $env:TEMP ('svetiset-' + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $tmp | Out-Null
  $zip = Join-Path $tmp 'app.zip'
  Invoke-WebRequest -UseBasicParsing -Uri $RepoZip -OutFile $zip
  Expand-Archive -Path $zip -DestinationPath $tmp -Force
  $src = Get-ChildItem -Path $tmp -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'index.html') } | Select-Object -First 1
  if (-not $src) { throw 'В скачанном архиве нет файлов приложения.' }

  Write-Host ('  2/3  Копирую в ' + $App)
  New-Item -ItemType Directory -Path $App -Force | Out-Null
  & robocopy.exe $src.FullName $App /MIR /R:1 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { throw 'Не получилось скопировать файлы.' }
  Remove-Item -Path $tmp -Recurse -Force -ErrorAction SilentlyContinue

  Write-Host '  3/3  Создаю иконку на рабочем столе и в меню «Пуск»...'
  $ps = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
  $server = Join-Path $App 'windows\server.ps1'
  $icon = Join-Path $App 'windows\icon.ico'
  $vbs = Join-Path $App 'windows\launch.vbs'
  $wscript = Join-Path $env:WINDIR 'System32\wscript.exe'
  # через launch.vbs сервер запускается без чёрного окна; если VBScript в Windows отключён — обычный запуск
  $useVbs = (Test-Path -LiteralPath $vbs) -and (Test-Path -LiteralPath (Join-Path $env:WINDIR 'System32\vbscript.dll'))
  $shell = New-Object -ComObject WScript.Shell
  foreach ($dir in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {
    if (-not $dir) { continue }
    foreach ($oldName in @('Свет и Сеть.lnk', 'На связи.lnk')) {
      $old = Join-Path $dir $oldName
      if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old -Force }
    }
    $lnk = $shell.CreateShortcut((Join-Path $dir 'InTouch.lnk'))
    if ($useVbs) {
      $lnk.TargetPath = $wscript
      $lnk.Arguments = '"' + $vbs + '"'
    } else {
      $lnk.TargetPath = $ps
      $lnk.Arguments = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $server + '" -Hidden'
    }
    $lnk.WorkingDirectory = $App
    $lnk.IconLocation = $icon + ',0'
    $lnk.WindowStyle = 7
    $lnk.Description = 'InTouch: интернет, свет и нагрузка на сеть'
    $lnk.Save()
  }

  Write-Host ''
  Write-Host '  Готово! На рабочем столе появилась иконка InTouch.' -ForegroundColor Green
  Write-Host '  Запускаю приложение, это окно закроется само...'
  if ($useVbs) { Start-Process -FilePath $wscript -ArgumentList @(('"' + $vbs + '"')) }
  else { Start-Process -FilePath $ps -WindowStyle Hidden -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', ('"' + $server + '"'), '-Hidden') }
  Start-Sleep -Seconds 4
  exit 0
} catch {
  Write-Host ''
  Write-Host ('  Ошибка: ' + $_.Exception.Message) -ForegroundColor Red
  Write-Host '  Проверь интернет и запусти установщик ещё раз.'
  exit 1
}
