# На связи — локальный сервер для Windows.
# Открывает приложение в отдельном окне и сообщает ему нагрузку на сеть компьютера,
# сигнал Wi-Fi, пинг до роутера и программы с открытыми соединениями.
# Запускается без окна (через launch.vbs). Закрыл окно приложения — сервер выключился сам.

param([switch]$Hidden)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

# Запустили старым ярлыком (с окном консоли) — прячем окно. Новый ярлык запускает сразу без окна.
if (-not $Hidden) {
  try {
    Add-Type -Name Win -Namespace NaSvyazi -MemberDefinition '[DllImport("kernel32.dll")] public static extern IntPtr GetConsoleWindow(); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);'
    $hwnd = [NaSvyazi.Win]::GetConsoleWindow()
    if ($hwnd -ne [IntPtr]::Zero) { [NaSvyazi.Win]::ShowWindow($hwnd, 0) | Out-Null }
  } catch {}
}
try { $Host.UI.RawUI.WindowTitle = 'На связи — сервер' } catch {}

$AppDir = [IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))
$AppRoot = $AppDir.TrimEnd('\') + '\'
$RepoZip = 'https://github.com/rttemka31/Test/archive/refs/heads/ccr-488f9c57-o3ple6.zip'
$PreferredPort = 8787
$IdleLimitSec = 120
$AppName = 'На связи'

function Write-Info([string]$text) { Write-Host ('[{0:HH:mm:ss}] {1}' -f (Get-Date), $text) }

# ---------- уже запущен? тогда просто открываем окно ----------
function Open-AppWindow([string]$url) {
  $chrome = @(
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
  ) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
  $edge = @(
    "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
  ) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
  $browser = $chrome
  if (-not $browser) { $browser = $edge }
  try {
    if ($browser) { Start-Process -FilePath $browser -ArgumentList @("--app=$url", '--window-size=1280,860') }
    else { Start-Process $url }
  } catch { Start-Process $url }
}

try {
  $r = Invoke-WebRequest -UseBasicParsing -Uri "http://localhost:$PreferredPort/api/ping" -TimeoutSec 2
  if ($r.Content -match 'svet-i-set') {
    # сервер уже работает: просим его проверить обновления и просто открываем окно
    try { Invoke-WebRequest -UseBasicParsing -Uri "http://localhost:$PreferredPort/api/update" -TimeoutSec 2 | Out-Null } catch {}
    Open-AppWindow "http://localhost:$PreferredPort/"
    exit
  }
} catch {}

# ---------- обновление в фоне: приложение увидит новый version.json и предложит обновиться ----------
# Результат каждой проверки пишется в %LOCALAPPDATA%\SvetISet\update.log
$LogFile = Join-Path (Split-Path -Parent $AppDir) 'update.log'
$script:lastUpdateStart = [DateTime]::MinValue

function Start-AppUpdate {
  if (([DateTime]::Now - $script:lastUpdateStart).TotalSeconds -lt 30) { return }
  $script:lastUpdateStart = [DateTime]::Now
  Start-Job -ArgumentList $RepoZip, $AppDir, $LogFile -ScriptBlock {
    param($zipUrl, $dir, $log)
    $stamp = Get-Date -Format 'yyyy-MM-dd HH:mm'
    try {
      [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
      $ProgressPreference = 'SilentlyContinue'
      $tmp = Join-Path $env:TEMP ('svetiset-' + [guid]::NewGuid().ToString('N'))
      New-Item -ItemType Directory -Path $tmp | Out-Null
      $zip = Join-Path $tmp 'app.zip'
      Invoke-WebRequest -UseBasicParsing -Uri $zipUrl -OutFile $zip -TimeoutSec 30
      Expand-Archive -Path $zip -DestinationPath $tmp -Force
      $src = Get-ChildItem -Path $tmp -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'index.html') } | Select-Object -First 1
      if (-not $src) { throw 'в архиве нет файлов приложения' }
      & robocopy.exe $src.FullName $dir /E /R:2 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
      if ($LASTEXITCODE -ge 8) { throw ('robocopy вернул код ' + $LASTEXITCODE) }
      $ver = '?'
      try { $ver = (Get-Content -LiteralPath (Join-Path $src.FullName 'version.json') -Raw -Encoding UTF8 | ConvertFrom-Json).v } catch {}
      Remove-Item -Path $tmp -Recurse -Force -ErrorAction SilentlyContinue
      Add-Content -LiteralPath $log -Encoding UTF8 -Value ($stamp + ' · скачана версия ' + $ver)
    } catch {
      Add-Content -LiteralPath $log -Encoding UTF8 -Value ($stamp + ' · ошибка: ' + $_.Exception.Message)
    }
  } | Out-Null
}
Start-AppUpdate

# ---------- ярлыки: имя «На связи» и запуск без чёрного окна ----------
function Update-Shortcuts {
  try {
    $shell = New-Object -ComObject WScript.Shell
    $vbs = Join-Path $PSScriptRoot 'launch.vbs'
    $icon = Join-Path $PSScriptRoot 'icon.ico'
    $useVbs = (Test-Path -LiteralPath $vbs) -and (Test-Path -LiteralPath (Join-Path $env:WINDIR 'System32\vbscript.dll'))
    foreach ($dir in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {
      if (-not $dir) { continue }
      $old = Join-Path $dir 'Свет и Сеть.lnk'
      $new = Join-Path $dir ($AppName + '.lnk')
      # если ярлык удалили сами — не возвращаем его
      if (-not ((Test-Path -LiteralPath $old) -or (Test-Path -LiteralPath $new))) { continue }
      $lnk = $shell.CreateShortcut($new)
      if ($useVbs) {
        $lnk.TargetPath = Join-Path $env:WINDIR 'System32\wscript.exe'
        $lnk.Arguments = '"' + $vbs + '"'
      } else {
        $lnk.TargetPath = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
        $lnk.Arguments = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $PSCommandPath + '" -Hidden'
      }
      $lnk.WorkingDirectory = $AppDir
      $lnk.IconLocation = $icon + ',0'
      $lnk.WindowStyle = 7
      $lnk.Description = $AppName + ': интернет, свет и нагрузка на сеть'
      $lnk.Save()
      if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old -Force }
    }
  } catch {}
}
Update-Shortcuts

# ---------- нагрузка на сеть ----------
$script:prev = @{}

function Get-NetLoad {
  $now = [DateTime]::UtcNow
  $list = @()
  foreach ($ni in [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
    if ($ni.OperationalStatus -ne [System.Net.NetworkInformation.OperationalStatus]::Up) { continue }
    $type = $ni.NetworkInterfaceType.ToString()
    if ($type -eq 'Loopback' -or $type -eq 'Tunnel') { continue }
    try { $st = $ni.GetIPStatistics() } catch { continue }
    $rx = [double]$st.BytesReceived
    $tx = [double]$st.BytesSent
    $rxRate = 0.0
    $txRate = 0.0
    if ($script:prev.ContainsKey($ni.Id)) {
      $p = $script:prev[$ni.Id]
      $dt = ($now - $p.t).TotalSeconds
      if ($dt -gt 0.2) {
        $rxRate = [math]::Max(0, ($rx - $p.rx) / $dt)
        $txRate = [math]::Max(0, ($tx - $p.tx) / $dt)
      }
    }
    $script:prev[$ni.Id] = @{ t = $now; rx = $rx; tx = $tx }

    $kind = 'other'
    if ($type -like 'Wireless*') { $kind = 'wifi' } elseif ($type -like '*Ethernet*' -or $type -like 'GigabitEthernet') { $kind = 'ethernet' }
    $gw = $null
    try {
      $g = $ni.GetIPProperties().GatewayAddresses | Where-Object {
        $_.Address.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork -and $_.Address.ToString() -ne '0.0.0.0'
      } | Select-Object -First 1
      if ($g) { $gw = $g.Address.ToString() }
    } catch {}
    $virtual = $ni.Description -match 'Virtual|VMware|VirtualBox|Hyper-V|TAP-|Npcap|Bluetooth|Loopback|WAN Miniport|Teredo|vEthernet|Wintun|WireGuard'
    $list += [pscustomobject]@{
      name = $ni.Name; desc = $ni.Description; kind = $kind
      rx = [math]::Round($rxRate); tx = [math]::Round($txRate)
      speed = [double]$ni.Speed; gw = $gw; virtual = [bool]$virtual
    }
  }
  return ,$list
}

# ---------- Wi-Fi (netsh), раз в 3 секунды ----------
$script:wifi = $null
$script:wifiAt = [DateTime]::MinValue

function Get-WifiInfo {
  if (([DateTime]::UtcNow - $script:wifiAt).TotalSeconds -lt 3) { return $script:wifi }
  $script:wifiAt = [DateTime]::UtcNow
  $info = $null
  try {
    $out = & netsh.exe wlan show interfaces 2>$null
    if ($out) {
      $info = [ordered]@{}
      foreach ($line in $out) {
        if ($line -match '^\s*SSID\s*:\s*(.+)$') { $info['ssid'] = $Matches[1].Trim() }
        elseif ($line -match ':\s*(\d{1,3})\s*%\s*$') { $info['signal'] = [int]$Matches[1] }
        elseif ($line -match '(Receive rate|Скорость при[её]ма)[^:]*:\s*([\d.,]+)') { $info['rxRate'] = [double]($Matches[2] -replace ',', '.') }
        elseif ($line -match '(Transmit rate|Скорость передачи)[^:]*:\s*([\d.,]+)') { $info['txRate'] = [double]($Matches[2] -replace ',', '.') }
        elseif ($line -match '^\s*(Channel|Канал)\s*:\s*(\d+)') { $info['channel'] = [int]$Matches[2] }
        elseif ($line -match '^\s*(Band|Диапазон)\s*:\s*(.+)$') { $info['band'] = $Matches[2].Trim() }
      }
      if (-not $info.Contains('ssid')) { $info = $null }
    }
  } catch { $info = $null }
  $script:wifi = $info
  return $info
}

# ---------- пинг до роутера, раз в 2 секунды ----------
$script:pinger = New-Object System.Net.NetworkInformation.Ping
$script:gwPing = $null
$script:gwPingAt = [DateTime]::MinValue

function Get-GatewayPing([string]$gw) {
  if (-not $gw) { return $null }
  if (([DateTime]::UtcNow - $script:gwPingAt).TotalSeconds -lt 2) { return $script:gwPing }
  $script:gwPingAt = [DateTime]::UtcNow
  $val = -1
  try {
    $r = $script:pinger.Send($gw, 800)
    if ($r.Status -eq [System.Net.NetworkInformation.IPStatus]::Success) { $val = [int]$r.RoundtripTime }
  } catch {}
  $script:gwPing = $val
  return $val
}

function Get-Stats {
  $all = Get-NetLoad
  $main = @($all | Where-Object { $_.gw -and -not $_.virtual })
  if ($main.Count -eq 0) { $main = @($all | Where-Object { -not $_.virtual }) }
  $rx = 0.0
  $tx = 0.0
  foreach ($a in $main) { $rx += $a.rx; $tx += $a.tx }
  $top = $main | Sort-Object -Property @{ Expression = { $_.rx + $_.tx } }, @{ Expression = { [int][bool]$_.gw } } -Descending | Select-Object -First 1
  $hasWifi = @($all | Where-Object { $_.kind -eq 'wifi' }).Count -gt 0
  $wifi = $null
  if ($hasWifi) { $wifi = Get-WifiInfo }
  $gw = $null
  if ($top) { $gw = $top.gw }
  return [ordered]@{
    app = 'svet-i-set'
    t = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    rx = [math]::Round($rx)
    tx = [math]::Round($tx)
    adapter = $top
    adapters = @($all)
    hasWifi = $hasWifi
    wifi = $wifi
    gw = $gw
    gwPing = (Get-GatewayPing $gw)
  }
}

# ---------- программы с открытыми соединениями ----------
function Get-NetApps {
  $res = @()
  try {
    $names = @{}
    foreach ($p in Get-Process) { $names[$p.Id] = $p.ProcessName }
    $conns = Get-NetTCPConnection -State Established -ErrorAction Stop |
      Where-Object { $_.RemoteAddress -notmatch '^(127\.|::1$|0\.0\.0\.0)' }
    $groups = $conns | ForEach-Object {
      $n = $names[[int]$_.OwningProcess]
      if (-not $n) { $n = 'Система' }
      $n
    } | Group-Object | Sort-Object Count -Descending | Select-Object -First 10
    foreach ($g in $groups) { $res += [pscustomobject]@{ name = $g.Name; count = $g.Count } }
  } catch {}
  return ,$res
}

# ---------- HTTP ----------
$Mime = @{
  '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'
  '.css' = 'text/css; charset=utf-8'; '.json' = 'application/json; charset=utf-8'
  '.webmanifest' = 'application/manifest+json; charset=utf-8'; '.png' = 'image/png'
  '.ico' = 'image/x-icon'; '.svg' = 'image/svg+xml'; '.md' = 'text/plain; charset=utf-8'
}

function Send-Bytes($ctx, [byte[]]$bytes, [string]$type, [int]$code = 200) {
  $res = $ctx.Response
  $res.StatusCode = $code
  $res.ContentType = $type
  $res.Headers.Add('Cache-Control', 'no-cache')
  $res.ContentLength64 = $bytes.Length
  $res.OutputStream.Write($bytes, 0, $bytes.Length)
  $res.OutputStream.Close()
}

function Send-Json($ctx, $obj) {
  $json = ConvertTo-Json -InputObject $obj -Depth 5 -Compress
  Send-Bytes $ctx ([Text.Encoding]::UTF8.GetBytes($json)) 'application/json; charset=utf-8'
}

function Send-Text($ctx, [string]$text, [int]$code) {
  Send-Bytes $ctx ([Text.Encoding]::UTF8.GetBytes($text)) 'text/plain; charset=utf-8' $code
}

$script:stopRequested = $false
$script:byeAt = $null

function Invoke-Request($ctx) {
  $path = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath)
  switch ($path) {
    '/api/ping' { Send-Json $ctx ([ordered]@{ app = 'svet-i-set'; v = 1 }); return }
    '/api/update' { Start-AppUpdate; Send-Json $ctx ([ordered]@{ started = $true }); return }
    '/api/bye' {
      # окно закрыли; если за 8 секунд никто не пришёл (это была не перезагрузка) — выключаемся
      $script:byeAt = (Get-Date).AddSeconds(8)
      Send-Json $ctx ([ordered]@{ ok = $true })
      return
    }
    '/api/info' {
      $lines = @()
      if (Test-Path -LiteralPath $LogFile) { $lines = @(Get-Content -LiteralPath $LogFile -Encoding UTF8 -Tail 5) }
      Send-Json $ctx ([ordered]@{ log = $lines })
      return
    }
    '/api/stats' { Send-Json $ctx (Get-Stats); return }
    '/api/apps' { Send-Json $ctx ([ordered]@{ apps = @(Get-NetApps) }); return }
    '/api/stop' {
      Send-Json $ctx ([ordered]@{ ok = $true })
      $script:stopRequested = $true
      return
    }
  }
  if ($path -eq '/' -or $path -eq '') { $path = '/index.html' }
  $rel = $path.TrimStart('/') -replace '/', '\'
  $full = [IO.Path]::GetFullPath((Join-Path $AppDir $rel))
  if (-not $full.StartsWith($AppRoot, [StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $full -PathType Leaf)) {
    Send-Text $ctx 'Не найдено' 404
    return
  }
  $ext = [IO.Path]::GetExtension($full).ToLowerInvariant()
  $type = $Mime[$ext]
  if (-not $type) { $type = 'application/octet-stream' }
  Send-Bytes $ctx ([IO.File]::ReadAllBytes($full)) $type
}

# Порт 8787; если занят чужой программой — следующий.
$listener = $null
$port = $null
foreach ($p in $PreferredPort..($PreferredPort + 10)) {
  $l = New-Object System.Net.HttpListener
  $l.Prefixes.Add("http://localhost:$p/")
  try { $l.Start(); $listener = $l; $port = $p; break } catch { try { $l.Close() } catch {} }
}
if (-not $listener) {
  # окна консоли не видно, поэтому сообщаем всплывающим окном
  try { (New-Object -ComObject WScript.Shell).Popup('Не получилось запустить: все порты 8787–8797 заняты другими программами.', 0, $AppName, 48) | Out-Null } catch {}
  exit 1
}

$url = "http://localhost:$port/"
Write-Host ''
Write-Host '  На связи — сервер запущен' -ForegroundColor Yellow
Write-Host "  Адрес: $url"
Write-Host '  Это окно можно свернуть. Чтобы остановить сервер, закрой его.'
Write-Host '  Когда окно приложения закрыто, сервер сам выключится через 3 минуты.'
Write-Host ''
Open-AppWindow $url

$lastHit = Get-Date
$lastUpdate = Get-Date
try {
  while ($listener.IsListening -and -not $script:stopRequested) {
    $task = $listener.GetContextAsync()
    $idle = $false
    while (-not $task.Wait(1000)) {
      if (((Get-Date) - $lastHit).TotalSeconds -gt $IdleLimitSec) { $idle = $true; break }
      if ($script:byeAt -and (Get-Date) -gt $script:byeAt) { $idle = $true; break }
    }
    if ($idle) { Write-Info 'Окно приложения закрыто — выключаюсь.'; break }
    # раз в час проверяем, не вышла ли новая версия (приложение само предложит обновиться)
    if (((Get-Date) - $lastUpdate).TotalHours -ge 1) { $lastUpdate = Get-Date; Start-AppUpdate }
    $ctx = $task.Result
    $lastHit = Get-Date
    if ($ctx.Request.Url.AbsolutePath -ne '/api/bye') { $script:byeAt = $null }
    try { Invoke-Request $ctx } catch {
      try { $ctx.Response.StatusCode = 500; $ctx.Response.Close() } catch {}
    }
  }
  if ($script:stopRequested) { Write-Info 'Сервер остановлен из приложения.' }
} finally {
  try { $listener.Stop(); $listener.Close() } catch {}
}
