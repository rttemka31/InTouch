# InTouch — локальный сервер для Windows.
# Открывает приложение в отдельном окне и сообщает ему нагрузку на сеть компьютера,
# сигнал Wi-Fi, пинг до роутера и программы с открытыми соединениями.
# Запускается без окна (через launch.vbs). Закрыл окно приложения — сервер выключился сам.

param([switch]$Hidden, [switch]$NoBrowser)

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
try { $Host.UI.RawUI.WindowTitle = 'InTouch — сервер' } catch {}

$AppDir = [IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))
$AppRoot = $AppDir.TrimEnd('\') + '\'
$RepoZip = 'https://github.com/rttemka31/InTouch/archive/refs/heads/ccr-488f9c57-o3ple6.zip'
$PreferredPort = 8787
$IdleLimitSec = 120
$AppName = 'InTouch'
# версия этого сервера и отпечаток файла: если обновление заменит server.ps1, сервер перезапустится сам
$ServerVersion = '?'
try { $ServerVersion = (Get-Content -LiteralPath (Join-Path $AppDir 'version.json') -Raw -Encoding UTF8 | ConvertFrom-Json).v } catch {}
$ServerHash = ''
try { $ServerHash = (Get-FileHash -LiteralPath $PSCommandPath -Algorithm SHA256).Hash } catch {}
$script:restart = $false

function Write-Info([string]$text) { Write-Host ('[{0:HH:mm:ss}] {1}' -f (Get-Date), $text) }

# ---------- окно приложения: Chrome или Edge в режиме программы ----------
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

# ---------- обновление: скачиваем прямо в этом процессе, без фоновых PowerShell ----------
# (раньше каждое обновление запускало отдельный powershell.exe — они могли копиться и съедать память)
# Результат каждой проверки пишется в %LOCALAPPDATA%\SvetISet\update.log
$LogFile = Join-Path (Split-Path -Parent $AppDir) 'update.log'
$script:lastUpdateStart = [DateTime]::MinValue
$script:upd = $null

function Write-UpdLog([string]$text) {
  try { Add-Content -LiteralPath $LogFile -Encoding UTF8 -Value ((Get-Date -Format 'yyyy-MM-dd HH:mm') + ' · ' + $text) } catch {}
}

# fromApi — запрос пришёл из приложения: такие разрешаем не чаще раза в 5 минут
function Start-AppUpdate([bool]$fromApi = $false) {
  if ($script:upd) { return }
  $min = 30
  if ($fromApi) { $min = 300 }
  if (([DateTime]::Now - $script:lastUpdateStart).TotalSeconds -lt $min) { return }
  $script:lastUpdateStart = [DateTime]::Now
  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $tmp = Join-Path $env:TEMP ('intouch-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $tmp | Out-Null
    $zip = Join-Path $tmp 'app.zip'
    $wc = New-Object System.Net.WebClient
    $script:upd = @{ task = $wc.DownloadFileTaskAsync($RepoZip, $zip); wc = $wc; zip = $zip; tmp = $tmp; started = [DateTime]::UtcNow }
  } catch { Write-UpdLog ('ошибка: ' + $_.Exception.Message) }
}

# Вызывается из главного цикла. Скачивание закончилось — распаковываем и копируем изменившиеся файлы.
# Возвращает $true, если изменился сам server.ps1 (тогда сервер перезапускается новой версией).
function Step-AppUpdate {
  $u = $script:upd
  if (-not $u) { return $false }
  if (-not $u.task.IsCompleted) {
    if (([DateTime]::UtcNow - $u.started).TotalSeconds -lt 90) { return $false }
    try { $u.wc.CancelAsync() } catch {}
  }
  $changed = $false
  try {
    if (-not $u.task.IsCompleted) { throw 'скачивание заняло больше полутора минут' }
    if ($u.task.IsFaulted) { throw $u.task.Exception.GetBaseException() }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $out = Join-Path $u.tmp 'x'
    [System.IO.Compression.ZipFile]::ExtractToDirectory($u.zip, $out)
    $src = Get-ChildItem -LiteralPath $out -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'index.html') } | Select-Object -First 1
    if (-not $src) { throw 'в архиве нет файлов приложения' }
    $count = 0
    foreach ($f in Get-ChildItem -LiteralPath $src.FullName -Recurse -File) {
      $rel = $f.FullName.Substring($src.FullName.Length).TrimStart('\')
      $dst = Join-Path $AppDir $rel
      $same = $false
      if (Test-Path -LiteralPath $dst) {
        if ((Get-Item -LiteralPath $dst).Length -eq $f.Length) {
          $same = (Get-FileHash -LiteralPath $dst -Algorithm MD5).Hash -eq (Get-FileHash -LiteralPath $f.FullName -Algorithm MD5).Hash
        }
      }
      if (-not $same) {
        New-Item -ItemType Directory -Path (Split-Path -Parent $dst) -Force | Out-Null
        Copy-Item -LiteralPath $f.FullName -Destination $dst -Force
        $count++
      }
    }
    $ver = '?'
    try { $ver = (Get-Content -LiteralPath (Join-Path $src.FullName 'version.json') -Raw -Encoding UTF8 | ConvertFrom-Json).v } catch {}
    Write-UpdLog ('скачана версия ' + $ver + ', изменилось файлов: ' + $count)
    if ($count -gt 0) {
      $h = (Get-FileHash -LiteralPath $PSCommandPath -Algorithm SHA256).Hash
      $changed = [bool]($ServerHash -and $h -ne $ServerHash)
    }
  } catch { Write-UpdLog ('ошибка: ' + $_.Exception.Message) }
  try { $u.wc.Dispose() } catch {}
  Remove-Item -LiteralPath $u.tmp -Recurse -Force -ErrorAction SilentlyContinue
  $script:upd = $null
  return $changed
}

# ---------- защита памяти ----------
# Смотрим «выделенную» память процесса (Private Bytes) — она учитывает и то, что Windows
# уже выгрузила в файл подкачки. Рабочий набор (Working Set) для этого не годится:
# у фонового процесса Windows его урезает, и утечка становится незаметной.
$script:startedAt = Get-Date
$script:memAt = Get-Date
$script:gcAt = Get-Date
$MemSoftLimitMB = 300   # выше — сервер сам аккуратно перезапускается
$MemHardLimitMB = 600   # выше — «сторож» завершает процесс, даже если сервер завис

function Get-PrivateMB {
  $p = [System.Diagnostics.Process]::GetCurrentProcess()
  try { return [int][math]::Round($p.PrivateMemorySize64 / 1MB) } finally { $p.Dispose() }
}

function Test-Memory {
  $now = Get-Date
  # раз в 5 минут — уборка мусора, чтобы освобождались системные ресурсы старых объектов
  if (($now - $script:gcAt).TotalMinutes -ge 5) {
    $script:gcAt = $now
    try { $global:Error.Clear() } catch {}  # журнал ошибок PowerShell держит ссылки на старые объекты
    [GC]::Collect(); [GC]::WaitForPendingFinalizers(); [GC]::Collect()
  }
  if (($now - $script:memAt).TotalSeconds -lt 20) { return $false }
  $script:memAt = $now
  $mb = Get-PrivateMB
  if ($mb -gt ($MemSoftLimitMB - 50)) {
    [GC]::Collect(); [GC]::WaitForPendingFinalizers(); [GC]::Collect()
    $mb = Get-PrivateMB
  }
  # первые 2 минуты не перезапускаемся, чтобы не попасть в круг «запуск — перезапуск»
  if ($mb -gt $MemSoftLimitMB -and ($now - $script:startedAt).TotalMinutes -ge 2) {
    Write-UpdLog ("сервер занял $mb МБ памяти — перезапускаюсь")
    return $true
  }
  # плановый перезапуск раз в 12 часов — на случай медленной утечки где-то в Windows
  if (($now - $script:startedAt).TotalHours -ge 12 -and -not $script:upd) {
    Write-UpdLog ("плановый перезапуск после 12 часов работы, память $mb МБ")
    return $true
  }
  return $false
}

# «Сторож» — отдельный поток внутри процесса (на C#). Он не зависит от основного цикла:
# даже если сервер где-то завис, при превышении лимита процесс будет закрыт и запущен заново.
$WatchdogSource = @'
using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading;
public static class InTouchWatchdog {
  static volatile bool started;
  static long limitMB;
  static string restartExe, restartArgs, logPath;
  public static void Start(long limit, string exe, string args, string log) {
    if (started) return;
    started = true;
    limitMB = limit; restartExe = exe; restartArgs = args; logPath = log;
    Thread t = new Thread(Loop);
    t.IsBackground = true;
    t.Name = "InTouchWatchdog";
    t.Start();
  }
  static void Loop() {
    while (true) {
      Thread.Sleep(10000);
      try {
        long mb;
        using (Process p = Process.GetCurrentProcess()) { mb = p.PrivateMemorySize64 / (1024 * 1024); }
        if (mb > limitMB) {
          try {
            File.AppendAllText(logPath, DateTime.Now.ToString("yyyy-MM-dd HH:mm") + " \u00b7 watchdog: " + mb + " MB, restart\r\n", new UTF8Encoding(false));
          } catch { }
          try { if (!String.IsNullOrEmpty(restartExe)) Process.Start(restartExe, restartArgs); } catch { }
          try { using (Process me = Process.GetCurrentProcess()) { me.Kill(); } } catch { }
          Environment.Exit(3);
        }
      } catch { }
    }
  }
}
'@

function Start-Watchdog {
  try {
    if (-not ('InTouchWatchdog' -as [type])) {
      # собираем один раз и храним рядом с приложением — следующие запуски быстрые
      $dll = Join-Path (Split-Path -Parent $AppDir) 'intouch-watchdog-2.dll'
      try {
        if (-not (Test-Path -LiteralPath $dll)) { Add-Type -TypeDefinition $WatchdogSource -OutputAssembly $dll -OutputType Library -IgnoreWarnings }
        if (-not ('InTouchWatchdog' -as [type])) { Add-Type -Path $dll }
      } catch {
        # файл испорчен или папка недоступна — собираем в памяти
        Remove-Item -LiteralPath $dll -Force -ErrorAction SilentlyContinue
        if (-not ('InTouchWatchdog' -as [type])) { Add-Type -TypeDefinition $WatchdogSource -IgnoreWarnings }
      }
    }
    $vbs = Join-Path $PSScriptRoot 'launch.vbs'
    if ((Test-Path -LiteralPath $vbs) -and (Test-Path -LiteralPath (Join-Path $env:WINDIR 'System32\vbscript.dll'))) {
      [InTouchWatchdog]::Start($MemHardLimitMB, (Join-Path $env:WINDIR 'System32\wscript.exe'), ('"' + $vbs + '" /nobrowser'), $LogFile)
    } else {
      [InTouchWatchdog]::Start($MemHardLimitMB, (Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'), ('-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $PSCommandPath + '" -Hidden -NoBrowser'), $LogFile)
    }
  } catch {
    # без сторожа сервер всё равно следит за памятью сам (Test-Memory)
    Write-UpdLog ('сторож памяти не запустился: ' + $_.Exception.Message)
  }
}

# ---------- лишние процессы ----------
# Закрываем другие копии сервера InTouch и «осиротевшие» фоновые PowerShell от старых версий.
function Stop-StaleServers {
  $killed = 0
  try {
    $procs = @(Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction Stop)
    $servers = @($procs | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -and $_.CommandLine -like '*SvetISet*server.ps1*' })
    $serverIds = @{}
    foreach ($p in $servers) { $serverIds[[int]$p.ProcessId] = $true }
    $alive = @{}
    foreach ($p in Get-Process) { $alive[[int]$p.Id] = $true }
    # фоновые задачи Start-Job из старых версий: их родитель — наш сервер или его уже нет
    $jobs = @($procs | Where-Object {
      $_.ProcessId -ne $PID -and $_.CommandLine -and $_.CommandLine -match '\s-s\s+-NoLogo\s+-NoProfile' -and
      ($serverIds.ContainsKey([int]$_.ParentProcessId) -or -not $alive.ContainsKey([int]$_.ParentProcessId))
    })
    foreach ($p in @($servers + $jobs)) {
      try { Stop-Process -Id $p.ProcessId -Force -ErrorAction Stop; $killed++ } catch {}
    }
    if ($killed) { Write-UpdLog ('закрыто лишних процессов PowerShell: ' + $killed) }
  } catch {}
  return $killed
}

# ---------- ярлыки: имя InTouch и запуск без чёрного окна ----------
function Update-Shortcuts {
  try {
    $shell = New-Object -ComObject WScript.Shell
    $vbs = Join-Path $PSScriptRoot 'launch.vbs'
    $icon = Join-Path $PSScriptRoot 'icon.ico'
    $useVbs = (Test-Path -LiteralPath $vbs) -and (Test-Path -LiteralPath (Join-Path $env:WINDIR 'System32\vbscript.dll'))
    foreach ($dir in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {
      if (-not $dir) { continue }
      $olds = @((Join-Path $dir 'Свет и Сеть.lnk'), (Join-Path $dir 'На связи.lnk'))
      $new = Join-Path $dir ($AppName + '.lnk')
      # если ярлык удалили сами — не возвращаем его
      $had = Test-Path -LiteralPath $new
      foreach ($o in $olds) { if (Test-Path -LiteralPath $o) { $had = $true } }
      if (-not $had) { continue }
      $lnk = $shell.CreateShortcut($new)
      if ($useVbs) {
        $target = Join-Path $env:WINDIR 'System32\wscript.exe'
        $args1 = '"' + $vbs + '"'
      } else {
        $target = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
        $args1 = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $PSCommandPath + '" -Hidden'
      }
      $hasOld = $false
      foreach ($o in $olds) { if (Test-Path -LiteralPath $o) { $hasOld = $true } }
      if (-not $hasOld -and $lnk.TargetPath -eq $target -and $lnk.Arguments -eq $args1) { continue }
      $lnk.TargetPath = $target
      $lnk.Arguments = $args1
      $lnk.WorkingDirectory = $AppDir
      $lnk.IconLocation = $icon + ',0'
      $lnk.WindowStyle = 7
      $lnk.Description = $AppName + ': интернет, свет и нагрузка на сеть'
      $lnk.Save()
      foreach ($o in $olds) { if (Test-Path -LiteralPath $o) { Remove-Item -LiteralPath $o -Force } }
    }
  } catch {}
}

# ---------- нагрузка на сеть ----------
$script:prev = @{}
$script:ipCache = @{}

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
    $virtual = $ni.Description -match 'Virtual|VMware|VirtualBox|Hyper-V|TAP-|Npcap|Bluetooth|Loopback|WAN Miniport|Teredo|vEthernet|Wintun|WireGuard'
    # шлюз и IP меняются редко — спрашиваем Windows раз в 30 секунд
    $c = $script:ipCache[$ni.Id]
    if (-not $c -or ($now - $c.at).TotalSeconds -ge 30) {
      $gw = $null
      $ip = $null
      try {
        $props = $ni.GetIPProperties()
        $g = $props.GatewayAddresses | Where-Object {
          $_.Address.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork -and $_.Address.ToString() -ne '0.0.0.0'
        } | Select-Object -First 1
        if ($g) { $gw = $g.Address.ToString() }
        $ua = $props.UnicastAddresses | Where-Object { $_.Address.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork } | Select-Object -First 1
        if ($ua) { $ip = $ua.Address.ToString() }
      } catch {}
      $c = @{ at = $now; gw = $gw; ip = $ip }
      $script:ipCache[$ni.Id] = $c
    }
    $gw = $c.gw
    $ip = $c.ip
    $list += [pscustomobject]@{
      name = $ni.Name; desc = $ni.Description; kind = $kind
      rx = [math]::Round($rxRate); tx = [math]::Round($txRate)
      speed = [double]$ni.Speed; gw = $gw; virtual = [bool]$virtual; ip = $ip
    }
  }
  return ,$list
}

# ---------- Wi-Fi (netsh), раз в 10 секунд ----------
$script:wifi = $null
$script:wifiAt = [DateTime]::MinValue

function Get-WifiInfo {
  $ErrorActionPreference = 'Continue'  # ошибки внешних команд не должны ронять сервер
  if (([DateTime]::UtcNow - $script:wifiAt).TotalSeconds -lt 10) { return $script:wifi }
  $script:wifiAt = [DateTime]::UtcNow
  $info = $null
  try {
    $out = & netsh.exe wlan show interfaces 2>$null
    if ($out) {
      $info = [ordered]@{}
      foreach ($line in $out) {
        if ($line -match '^\s*SSID\s*:\s*(.+)$') { $info['ssid'] = $Matches[1].Trim() }
        elseif ($line -match '^\s*(AP )?BSSID\s*:\s*([0-9a-fA-F:]{17})') { $info['bssid'] = $Matches[2].ToLower() }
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

# ---------- пинг без задержек: до роутера и до интернета (1.1.1.1) ----------
# Каждый запрос /api/stats забирает результат прошлого пинга и запускает новый,
# так сервер не ждёт ответа. По последним 60 замерам считаем потери и джиттер.
$script:probes = @{}

function Step-Probe([string]$key, [string]$target) {
  if (-not $target) { return }
  if (-not $script:probes.ContainsKey($key)) {
    $script:probes[$key] = @{ task = $null; pinger = $null; target = $target; at = [DateTime]::MinValue; hist = New-Object System.Collections.ArrayList }
  }
  $p = $script:probes[$key]
  if ($p.target -ne $target) { $p.target = $target; $p.hist.Clear(); $p.task = $null }
  if ($p.task) {
    if ($p.task.IsCompleted) {
      $v = -1
      try {
        $r = $p.task.Result
        if ($r.Status -eq [System.Net.NetworkInformation.IPStatus]::Success) { $v = [int]$r.RoundtripTime }
      } catch {}
      [void]$p.hist.Add($v)
      $p.task = $null
      try { $p.pinger.Dispose() } catch {}
      $p.pinger = $null
    } elseif (([DateTime]::UtcNow - $p.at).TotalSeconds -gt 3) {
      [void]$p.hist.Add(-1)
      $p.task = $null
      $p.pinger = $null  # зависший пинг не трогаем, сборщик мусора уберёт
    } else { return }
    while ($p.hist.Count -gt 60) { $p.hist.RemoveAt(0) }
  }
  if (([DateTime]::UtcNow - $p.at).TotalMilliseconds -ge 1900) {
    try {
      $p.pinger = New-Object System.Net.NetworkInformation.Ping
      $p.task = $p.pinger.SendPingAsync($target, 1000)
      $p.at = [DateTime]::UtcNow
    } catch {}
  }
}

function Get-ProbeStats([string]$key) {
  if (-not $script:probes.ContainsKey($key)) { return $null }
  $h = @($script:probes[$key].hist)
  if ($h.Count -eq 0) { return $null }
  $ok = @($h | Where-Object { $_ -ge 0 })
  $avg = $null
  $jit = $null
  if ($ok.Count -gt 0) { $avg = [math]::Round(($ok | Measure-Object -Average).Average) }
  if ($ok.Count -gt 1) {
    $sum = 0.0
    for ($i = 1; $i -lt $ok.Count; $i++) { $sum += [math]::Abs($ok[$i] - $ok[$i - 1]) }
    $jit = [math]::Round($sum / ($ok.Count - 1), 1)
  }
  return [ordered]@{
    last = $h[$h.Count - 1]
    loss = [math]::Round(100.0 * ($h.Count - $ok.Count) / $h.Count, 1)
    jitter = $jit
    avg = $avg
    n = $h.Count
    target = $script:probes[$key].target
  }
}

# ---------- ИБП: Windows видит его как батарею, если он подключён по USB ----------
$script:formsLoaded = $false
$script:ups = $null
$script:upsAt = [DateTime]::MinValue

function Get-UpsInfo {
  # есть ИБП — смотрим раз в 10 секунд, нет — раз в минуту (вдруг подключат)
  $every = 60
  if ($script:ups) { $every = 10 }
  if (([DateTime]::UtcNow - $script:upsAt).TotalSeconds -lt $every) { return $script:ups }
  $script:upsAt = [DateTime]::UtcNow
  $info = $null
  try {
    foreach ($b in @(Get-CimInstance -ClassName Win32_Battery -ErrorAction Stop)) {
      $label = ([string]$b.Name + ' ' + [string]$b.DeviceID)
      # свинцовый аккумулятор (Chemistry = 3) или имя производителя ИБП
      $isUps = ($b.Chemistry -eq 3) -or ($label -match 'UPS|APC|Back-?UPS|Ippon|Powercom|CyberPower|Eaton|ИБП')
      if (-not $isUps) { continue }
      if (-not $script:formsLoaded) { try { Add-Type -AssemblyName System.Windows.Forms } catch {}; $script:formsLoaded = $true }
      $line = 'Unknown'
      try { $line = [System.Windows.Forms.SystemInformation]::PowerStatus.PowerLineStatus.ToString() } catch {}
      $onBattery = ($line -eq 'Offline') -or ($line -eq 'Unknown' -and $b.BatteryStatus -eq 1)
      $runtime = $null
      if ($b.EstimatedRunTime -and $b.EstimatedRunTime -lt 10000) { $runtime = [int]$b.EstimatedRunTime }
      $info = [ordered]@{
        name = ([string]$b.Name).Trim()
        pct = [int]$b.EstimatedChargeRemaining
        onBattery = [bool]$onBattery
        runtime = $runtime
      }
      break
    }
  } catch {}
  $script:ups = $info
  return $info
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
  Step-Probe 'gw' $gw
  Step-Probe 'inet' '1.1.1.1'
  $gwStats = Get-ProbeStats 'gw'
  $gwPing = $null
  if ($gwStats) { $gwPing = $gwStats.last }
  $localIp = $null
  if ($top) { $localIp = $top.ip }
  return [ordered]@{
    app = 'svet-i-set'
    sv = $ServerVersion
    mem = (Get-PrivateMB)
    localIp = $localIp
    t = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    rx = [math]::Round($rx)
    tx = [math]::Round($tx)
    adapter = $top
    hasWifi = $hasWifi
    wifi = $wifi
    gw = $gw
    gwPing = $gwPing
    gwStats = $gwStats
    inet = (Get-ProbeStats 'inet')
    ups = (Get-UpsInfo)
  }
}

# ---------- «где поломка»: проверка DNS ----------
function Get-Diag {
  $ErrorActionPreference = 'Continue'  # ошибки внешних команд не должны ронять сервер
  $dnsOk = $false
  $dnsMs = $null
  $dnsServers = @()
  try {
    $sw = [Diagnostics.Stopwatch]::StartNew()
    $t = [System.Net.Dns]::GetHostAddressesAsync('www.google.com')
    if ($t.Wait(2000) -and $t.Status -eq 'RanToCompletion' -and $t.Result.Count -gt 0) { $dnsOk = $true; $dnsMs = [int]$sw.ElapsedMilliseconds }
  } catch {}
  try {
    foreach ($ni in [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
      if ($ni.OperationalStatus -ne [System.Net.NetworkInformation.OperationalStatus]::Up) { continue }
      $props = $ni.GetIPProperties()
      if (-not ($props.GatewayAddresses | Where-Object { $_.Address.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork })) { continue }
      foreach ($d in $props.DnsAddresses) { if ($d.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork) { $dnsServers += $d.ToString() } }
    }
  } catch {}
  return [ordered]@{
    dnsOk = $dnsOk; dnsMs = $dnsMs; dnsServers = @($dnsServers | Select-Object -Unique)
    gw = (Get-ProbeStats 'gw'); inet = (Get-ProbeStats 'inet')
  }
}

# ---------- кто подключён к домашней сети ----------
# Сканирование идёт по шагам, чтобы сервер не «замирал» на несколько секунд:
# приложение спрашивает снова, пока не получит готовый список (pending = ещё ищу).
$script:scan = $null
$script:scanResult = $null

function Get-MyNet {
  foreach ($ni in [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
    if ($ni.OperationalStatus -ne [System.Net.NetworkInformation.OperationalStatus]::Up) { continue }
    try {
      $props = $ni.GetIPProperties()
      $gw = $props.GatewayAddresses | Where-Object { $_.Address.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork -and $_.Address.ToString() -ne '0.0.0.0' } | Select-Object -First 1
      if (-not $gw) { continue }
      $ua = $props.UnicastAddresses | Where-Object { $_.Address.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork } | Select-Object -First 1
      if (-not $ua) { continue }
      return @{ ip = $ua.Address.ToString(); gw = $gw.Address.ToString(); mac = $ni.GetPhysicalAddress().ToString(); index = $props.GetIPv4Properties().Index; name = $env:COMPUTERNAME }
    } catch {}
  }
  return $null
}

function Get-LanDevices([bool]$force) {
  $ErrorActionPreference = 'Continue'  # ошибки внешних команд не должны ронять сервер
  $s = $script:scan
  if ($s -and ([DateTime]::UtcNow - $s.started).TotalSeconds -gt 20) { $script:scan = $null; $s = $null }
  if (-not $s -and -not $force -and $script:scanResult -and ([DateTime]::UtcNow - $script:scanResult.at).TotalSeconds -lt 20) {
    return $script:scanResult.data
  }

  # шаг 1: пингуем всю подсеть /24 — даже если устройство не отвечает на пинг, оно попадёт в таблицу ARP
  if (-not $s) {
    $me = Get-MyNet
    if (-not $me) { return [ordered]@{ devices = @(); error = 'no-network' } }
    $base = (($me.ip -split '\.')[0..2]) -join '.'
    $tasks = New-Object System.Collections.ArrayList
    $pingers = New-Object System.Collections.ArrayList
    for ($i = 1; $i -le 254; $i++) {
      try { $pg = New-Object System.Net.NetworkInformation.Ping; [void]$pingers.Add($pg); [void]$tasks.Add($pg.SendPingAsync("$base.$i", 600)) } catch { [void]$tasks.Add($null) }
    }
    $script:scan = @{ stage = 'ping'; me = $me; base = $base; tasks = $tasks; pingers = $pingers; at = [DateTime]::UtcNow; started = [DateTime]::UtcNow }
    return [ordered]@{ pending = $true; stage = 'ping' }
  }

  $age = ([DateTime]::UtcNow - $s.at).TotalSeconds

  # шаг 2: пинги закончились — читаем таблицу ARP и запускаем поиск имён
  if ($s.stage -eq 'ping') {
    $left = @($s.tasks | Where-Object { $_ -and -not $_.IsCompleted }).Count
    if ($left -gt 0 -and $age -lt 1.5) { return [ordered]@{ pending = $true; stage = 'ping' } }
    $rtt = @{}
    for ($i = 0; $i -lt $s.tasks.Count; $i++) {
      $t = $s.tasks[$i]
      if ($t -and $t.Status -eq 'RanToCompletion' -and $t.Result.Status -eq [System.Net.NetworkInformation.IPStatus]::Success) { $rtt["$($s.base).$($i + 1)"] = [int]$t.Result.RoundtripTime }
    }
    $neigh = @()
    try {
      $b = $s.base
      $neigh = @(Get-NetNeighbor -AddressFamily IPv4 -InterfaceIndex $s.me.index -ErrorAction Stop | Where-Object {
        $_.IPAddress -like "$b.*" -and $_.IPAddress -notmatch '\.(0|255)$' -and
        $_.State -ne 'Unreachable' -and $_.State -ne 'Incomplete' -and $_.LinkLayerAddress -and
        $_.LinkLayerAddress -notmatch '^(00-00-00-00-00-00|FF-FF-FF-FF-FF-FF)$'
      })
    } catch {}
    # имена по обратному DNS (у многих роутеров это имя устройства)
    $names = @{}
    foreach ($n in $neigh) { try { $names[$n.IPAddress] = [System.Net.Dns]::GetHostEntryAsync($n.IPAddress) } catch {} }
    foreach ($pg in $s.pingers) { try { $pg.Dispose() } catch {} }
    $s.pingers = $null; $s.tasks = $null
    $s.stage = 'dns'; $s.rtt = $rtt; $s.neigh = $neigh; $s.names = $names; $s.at = [DateTime]::UtcNow
    return [ordered]@{ pending = $true; stage = 'dns' }
  }

  # шаг 3: имена нашлись (или прошло 1,5 с) — собираем список
  $left = @($s.names.Values | Where-Object { -not $_.IsCompleted }).Count
  if ($left -gt 0 -and $age -lt 1.5) { return [ordered]@{ pending = $true; stage = 'dns' } }
  $list = New-Object System.Collections.ArrayList
  [void]$list.Add([ordered]@{ ip = $s.me.ip; mac = $s.me.mac; name = $s.me.name; me = $true; gateway = $false; online = $true; rtt = 0 })
  foreach ($n in $s.neigh) {
    $host1 = $null
    $t = $s.names[$n.IPAddress]
    if ($t -and $t.Status -eq 'RanToCompletion' -and $t.Result.HostName -and $t.Result.HostName -ne $n.IPAddress) { $host1 = $t.Result.HostName }
    $r = $null
    if ($s.rtt.ContainsKey($n.IPAddress)) { $r = $s.rtt[$n.IPAddress] }
    [void]$list.Add([ordered]@{
      ip = $n.IPAddress; mac = $n.LinkLayerAddress; name = $host1
      me = $false; gateway = ($n.IPAddress -eq $s.me.gw)
      online = ($null -ne $r -or $n.State -eq 'Reachable'); rtt = $r
    })
  }
  $data = [ordered]@{ devices = @($list); subnet = "$($s.base).0/24"; gw = $s.me.gw }
  $script:scanResult = @{ at = [DateTime]::UtcNow; data = $data }
  $script:scan = $null
  return $data
}

# ---------- соседские Wi-Fi сети ----------
function Get-WifiScan {
  $ErrorActionPreference = 'Continue'  # ошибки внешних команд не должны ронять сервер
  $nets = New-Object System.Collections.ArrayList
  $out = @(& netsh.exe wlan show networks mode=bssid 2>&1 | ForEach-Object { [string]$_ })
  $text = $out -join "`n"
  if ($text -match 'location|расположени|местоположени') { return [ordered]@{ nets = @(); error = 'location' } }
  $cur = $null
  $bss = $null
  foreach ($line in $out) {
    if ($line -match '^SSID\s+\d+\s*:\s*(.*)$') {
      $cur = [ordered]@{ ssid = $Matches[1].Trim(); auth = ''; bssids = (New-Object System.Collections.ArrayList) }
      [void]$nets.Add($cur)
      $bss = $null
    } elseif ($cur -and $line -match '^\s*(Authentication|Проверка подлинности)\s*:\s*(.+)$') { $cur.auth = $Matches[2].Trim() }
    elseif ($cur -and $line -match '^\s*BSSID\s+\d+\s*:\s*([0-9a-fA-F:]{17})') {
      $bss = [ordered]@{ bssid = $Matches[1].ToLower(); signal = $null; channel = $null; band = $null; radio = $null }
      [void]$cur.bssids.Add($bss)
    }
    elseif ($bss -and $line -match '^\s*(Signal|Сигнал)\s*:\s*(\d{1,3})\s*%') { $bss.signal = [int]$Matches[2] }
    elseif ($bss -and $line -match '^\s*(Channel|Канал)\s*:\s*(\d+)\s*$') { $bss.channel = [int]$Matches[2] }
    elseif ($bss -and $line -match '^\s*(Band|Диапазон)\s*:\s*(.+)$') { $bss.band = $Matches[2].Trim() }
    elseif ($bss -and $line -match '^\s*(Radio type|Тип радио\S*)\s*:\s*(.+)$') { $bss.radio = $Matches[2].Trim() }
  }
  $res = @()
  foreach ($n in $nets) { $res += [ordered]@{ ssid = $n.ssid; auth = $n.auth; bssids = @($n.bssids) } }
  $err = $null
  if ($res.Count -eq 0) { $err = 'empty' }
  $curInfo = Get-WifiInfo
  return [ordered]@{ nets = $res; error = $err; current = $curInfo }
}

# ---------- программы с открытыми соединениями ----------
$script:drawingLoaded = $false
$script:wmiTried = @{}
$script:appPaths = @{}
$script:iconCache = @{}
$script:iconErr = @{}

$script:appsCache = $null
function Get-NetApps {
  if ($script:appsCache -and ((Get-Date) - $script:appsCache.at).TotalSeconds -lt 10) { return ,$script:appsCache.data }
  $res = @()
  $procs = @{}
  try {
    foreach ($p in Get-Process) { $procs[$p.Id] = $p }
    $conns = Get-NetTCPConnection -State Established -ErrorAction Stop |
      Where-Object { $_.RemoteAddress -notmatch '^(127\.|::1$|0\.0\.0\.0)' }
    $groups = $conns | ForEach-Object {
      $pp = $procs[[int]$_.OwningProcess]
      if ($pp) { $pp.ProcessName } else { 'Система' }
    } | Group-Object | Sort-Object Count -Descending | Select-Object -First 12
    foreach ($g in $groups) {
      $title = $null
      $path = $null
      $first = $true
      $known = $script:appPaths[$g.Name.ToLowerInvariant()]
      if ($known) { $path = $known }
      foreach ($cand in @($procs.Values | Where-Object { $_.ProcessName -eq $g.Name } | Select-Object -First 4)) {
        if (-not $title) { try { $title = $cand.Description } catch {} }
        if ($path) { break }
        try { $path = $cand.Path } catch {}
        if (-not $path) { try { $path = $cand.MainModule.FileName } catch {} }
        # запрос к WMI — только один раз на программу, чтобы не нагружать систему
        if (-not $path -and $first -and -not $script:wmiTried.ContainsKey($g.Name)) {
          $script:wmiTried[$g.Name] = $true
          try { $path = (Get-CimInstance Win32_Process -Filter ('ProcessId=' + $cand.Id) -ErrorAction Stop).ExecutablePath } catch {}
        }
        $first = $false
        if (-not $title) { try { $title = $cand.Description } catch {} }
        if ($path) { break }
      }
      if ($path) { $script:appPaths[$g.Name.ToLowerInvariant()] = $path }
      $res += [pscustomobject]@{ name = $g.Name; title = $title; count = $g.Count; icon = [bool]$path }
    }
  } catch {}
  # объекты процессов держат системные дескрипторы — сразу освобождаем
  foreach ($p in $procs.Values) { try { $p.Dispose() } catch {} }
  $script:appsCache = @{ at = Get-Date; data = $res }
  return ,$res
}

# Иконка программы из её .exe — в PNG
function Get-AppIcon([string]$name) {
  $key = ([string]$name).ToLowerInvariant()
  if ($script:iconCache.ContainsKey($key)) { return ,$script:iconCache[$key] }
  $bytes = $null
  $path = $script:appPaths[$key]
  if (-not $path) { $script:iconErr[$key] = 'Windows не показывает, где лежит эта программа' }
  else {
    try {
      if (-not $script:drawingLoaded) { Add-Type -AssemblyName System.Drawing; $script:drawingLoaded = $true }
      $ico = [System.Drawing.Icon]::ExtractAssociatedIcon($path)
      if (-not $ico) { throw 'в файле нет иконки' }
      $bmp = $ico.ToBitmap()
      $ms = New-Object System.IO.MemoryStream
      $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
      $bytes = $ms.ToArray()
      $ms.Dispose(); $bmp.Dispose(); $ico.Dispose()
    } catch { $script:iconErr[$key] = [string]$_.Exception.Message }
  }
  # удачные иконки запоминаем, неудачи — нет (вдруг в следующий раз получится)
  if ($bytes) { $script:iconCache[$key] = $bytes }
  return ,$bytes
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
  $json = ConvertTo-Json -InputObject $obj -Depth 8 -Compress
  Send-Bytes $ctx ([Text.Encoding]::UTF8.GetBytes($json)) 'application/json; charset=utf-8'
}

function Send-Text($ctx, [string]$text, [int]$code) {
  Send-Bytes $ctx ([Text.Encoding]::UTF8.GetBytes($text)) 'text/plain; charset=utf-8' $code
}

$script:stopRequested = $false
$script:byeAt = $null

function Invoke-Request($ctx) {
  $path = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath)
  # запросы к /api/ — только от самого приложения: чужой сайт в браузере не должен выключать сервер или читать данные
  $site = [string]$ctx.Request.Headers['Sec-Fetch-Site']
  if ($path.StartsWith('/api/') -and $site -and $site -ne 'same-origin' -and $site -ne 'none') {
    Send-Text $ctx 'Forbidden' 403
    return
  }
  switch ($path) {
    '/api/ping' { Send-Json $ctx ([ordered]@{ app = 'svet-i-set'; v = 1; sv = $ServerVersion }); return }
    '/api/appicon' {
      $n = [string]$ctx.Request.QueryString['n']
      $b = Get-AppIcon $n
      if ($b -and $b.Length -gt 0) { Send-Bytes $ctx ([byte[]]$b) 'image/png' }
      else {
        $why = $script:iconErr[$n.ToLowerInvariant()]
        if (-not $why) { $why = 'иконка не найдена' }
        Send-Bytes $ctx ([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject ([ordered]@{ error = $why }) -Compress))) 'application/json; charset=utf-8' 404
      }
      return
    }
    '/api/update' { Start-AppUpdate $true; Send-Json $ctx ([ordered]@{ started = $true }); return }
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
    '/api/apps' { $apps = Get-NetApps; Send-Json $ctx ([ordered]@{ apps = $apps }); return }
    '/api/diag' { Send-Json $ctx (Get-Diag); return }
    '/api/devices' { Send-Json $ctx (Get-LanDevices ([bool]$ctx.Request.QueryString['force'])); return }
    '/api/wifi-scan' { Send-Json $ctx (Get-WifiScan); return }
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

# Порт 8787. Если занят — это либо уже запущенный InTouch (тогда просто открываем окно),
# либо чужая программа (тогда берём следующий порт).
function Start-Listener([int]$p) {
  $l = New-Object System.Net.HttpListener
  $l.Prefixes.Add("http://localhost:$p/")
  try { $l.Start(); return $l } catch { try { $l.Close() } catch {}; return $null }
}
$listener = $null
$port = $null
# после самообновления старый сервер ещё пару секунд держит порт — подождём его
$tries = 1
if ($NoBrowser) { $tries = 12 }
for ($i = 0; $i -lt $tries -and -not $listener; $i++) {
  $listener = Start-Listener $PreferredPort
  if (-not $listener -and $i -lt $tries - 1) { Start-Sleep -Milliseconds 500 }
}
if ($listener) { $port = $PreferredPort }
else {
  try {
    $r = Invoke-WebRequest -UseBasicParsing -Uri "http://localhost:$PreferredPort/api/ping" -TimeoutSec 2
    if ($r.Content -match 'svet-i-set') {
      # InTouch уже работает: просим его проверить обновления и открываем окно
      try { Invoke-WebRequest -UseBasicParsing -Uri "http://localhost:$PreferredPort/api/update" -TimeoutSec 2 | Out-Null } catch {}
      if (-not $NoBrowser) { Open-AppWindow "http://localhost:$PreferredPort/" }
      exit
    }
  } catch {}
  # 8787 держит зависшая копия InTouch? Закрываем её и пробуем ещё раз
  if ((Stop-StaleServers) -gt 0) {
    for ($i = 0; $i -lt 8 -and -not $listener; $i++) {
      Start-Sleep -Milliseconds 400
      $listener = Start-Listener $PreferredPort
    }
    if ($listener) { $port = $PreferredPort }
  }
  if (-not $listener) {
    foreach ($p in ($PreferredPort + 1)..($PreferredPort + 10)) {
      $listener = Start-Listener $p
      if ($listener) { $port = $p; break }
    }
  }
}
if (-not $listener) {
  # окна консоли не видно, поэтому сообщаем всплывающим окном
  try { (New-Object -ComObject WScript.Shell).Popup('Не получилось запустить: все порты 8787–8797 заняты другими программами.', 0, $AppName, 48) | Out-Null } catch {}
  exit 1
}

$url = "http://localhost:$port/"
Write-Host ''
Write-Host '  InTouch — сервер запущен' -ForegroundColor Yellow
Write-Host "  Адрес: $url, версия $ServerVersion"
Write-Host '  Когда окно приложения закрыто, сервер выключается сам.'
Write-Host ''
if (-not $NoBrowser) { Open-AppWindow $url }
# окно уже открывается — теперь можно заняться ярлыками и убрать лишние процессы
Update-Shortcuts
[void](Stop-StaleServers)
Start-Watchdog

$lastHit = Get-Date
# проверка обновлений — через 15 секунд после запуска (чтобы не мешать открытию), потом раз в час
$lastUpdate = (Get-Date).AddHours(-1).AddSeconds(15)
try {
  while ($listener.IsListening -and -not $script:stopRequested) {
    $task = $listener.GetContextAsync()
    $idle = $false
    while (-not $task.Wait(1000)) {
      if (((Get-Date) - $lastHit).TotalSeconds -gt $IdleLimitSec) { $idle = $true; break }
      if ($script:byeAt -and (Get-Date) -gt $script:byeAt) { $idle = $true; break }
      if (Step-AppUpdate) { $script:restart = $true; break }
      if (Test-Memory) { $script:restart = $true; break }
    }
    if ($script:restart) { Write-Info 'Перезапускаюсь новой копией сервера.'; break }
    if ($idle) { Write-Info 'Окно приложения закрыто — выключаюсь.'; break }
    # раз в час проверяем, не вышла ли новая версия (приложение само предложит обновиться)
    if (((Get-Date) - $lastUpdate).TotalHours -ge 1) { $lastUpdate = Get-Date; Start-AppUpdate }
    $ctx = $task.Result
    $lastHit = Get-Date
    if ($ctx.Request.Url.AbsolutePath -ne '/api/bye') { $script:byeAt = $null }
    try { Invoke-Request $ctx } catch {
      # отдаём причину ошибки, чтобы приложение могло её показать
      $msg = $_.Exception.Message
      try {
        Send-Bytes $ctx ([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject ([ordered]@{ error = $msg }) -Compress))) 'application/json; charset=utf-8' 500
      } catch {
        try { $ctx.Response.StatusCode = 500; $ctx.Response.Close() } catch {}
      }
    }
    if (Step-AppUpdate) { $script:restart = $true; Write-Info 'Скачана новая версия сервера — перезапускаюсь.'; break }
    if (Test-Memory) { $script:restart = $true; break }
  }
  if ($script:stopRequested) { Write-Info 'Сервер остановлен из приложения.' }
} finally {
  try { $listener.Stop(); $listener.Close() } catch {}
}

# Перезапуск новой версией без нового окна: открытое окно приложения само переподключится.
if ($script:restart) {
  Start-Sleep -Milliseconds 300
  $vbs = Join-Path $PSScriptRoot 'launch.vbs'
  if ((Test-Path -LiteralPath $vbs) -and (Test-Path -LiteralPath (Join-Path $env:WINDIR 'System32\vbscript.dll'))) {
    Start-Process -FilePath (Join-Path $env:WINDIR 'System32\wscript.exe') -ArgumentList @(('"' + $vbs + '"'), '/nobrowser')
  } else {
    Start-Process -FilePath (Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe') -WindowStyle Hidden -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', ('"' + $PSCommandPath + '"'), '-Hidden', '-NoBrowser')
  }
}
