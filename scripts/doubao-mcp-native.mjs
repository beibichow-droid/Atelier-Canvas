import { spawn } from 'node:child_process';

// Restart Manager requests a normal application shutdown. Never use RmForceShutdown.
const script = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$setup = [Console]::In.ReadToEnd() | ConvertFrom-Json
if ($setup.operation -eq 'evaluate') {
  $socket = New-Object System.Net.WebSockets.ClientWebSocket
  $cancel = New-Object System.Threading.CancellationTokenSource
  $cancel.CancelAfter(55000)
  try {
    $null = $socket.ConnectAsync([Uri]$setup.url, $cancel.Token).GetAwaiter().GetResult()
    $request = @{ id=1; method=$setup.method; params=$setup.params } | ConvertTo-Json -Depth 10 -Compress
    $bytes = [Text.Encoding]::UTF8.GetBytes($request)
    $null = $socket.SendAsync([ArraySegment[byte]]::new($bytes), [Net.WebSockets.WebSocketMessageType]::Text, $true, $cancel.Token).GetAwaiter().GetResult()
    $buffer = New-Object byte[] 16384
    while ($socket.State -eq [Net.WebSockets.WebSocketState]::Open) {
      $stream = New-Object IO.MemoryStream
      try {
        do {
          $part = $socket.ReceiveAsync([ArraySegment[byte]]::new($buffer), $cancel.Token).GetAwaiter().GetResult()
          if ($part.MessageType -eq [Net.WebSockets.WebSocketMessageType]::Close) { throw 'Connection closed' }
          $stream.Write($buffer, 0, $part.Count)
        } while (!$part.EndOfMessage)
        $message = [Text.Encoding]::UTF8.GetString($stream.ToArray())
        if (($message | ConvertFrom-Json).id -eq 1) { [Console]::Out.Write($message); break }
      } finally { $stream.Dispose() }
    }
  } finally { $socket.Dispose(); $cancel.Dispose() }
  exit
}
$main = @(Get-CimInstance Win32_Process -Filter "Name='Doubao.exe'" | Where-Object { $_.CommandLine -notmatch '--type=' -and $_.SessionId -eq (Get-Process -Id $PID).SessionId })
if ($main.Count -gt 1) { throw 'Multiple Doubao profiles are running' }
$exe = if ($main.Count) { $main[0].ExecutablePath } else {
  $entry = [Microsoft.Win32.Registry]::GetValue('HKEY_CURRENT_USER\Software\Classes\doubaoapp\shell\open\command', '', '')
  if (!$entry) { $entry = [Microsoft.Win32.Registry]::GetValue('HKEY_CLASSES_ROOT\doubaoapp\shell\open\command', '', '') }
  if ($entry -match '^"([^"]+\.exe)"') { $Matches[1] }
}
if (!$exe -or !(Test-Path -LiteralPath $exe) -or [IO.Path]::GetFileName($exe) -ine 'Doubao.exe') { throw 'Doubao installation not found' }
$profile = Join-Path $env:LOCALAPPDATA 'Doubao\User Data'
$debugPort = $null
if ($main.Count) {
  if ($main[0].CommandLine -match '--user-data-dir="([^"]+)"') { $profile = $Matches[1] }
  elseif ($main[0].CommandLine -match '--user-data-dir=([^ ]+)') { $profile = $Matches[1] }
  if ($main[0].CommandLine -match '--remote-debugging-port[= ](\d+)') { $debugPort = [int]$Matches[1] }
}
if ($setup.operation -eq 'inspect') {
  @{ executable=$exe; profile=$profile; processId=$(if ($main.Count) { $main[0].ProcessId } else { $null }); debugPort=$debugPort; version=(Get-Item -LiteralPath $exe).VersionInfo.ProductVersion } | ConvertTo-Json -Compress
  exit
}
if ($setup.operation -eq 'stop') {
  if (!$main.Count) { '{}' ; exit }
  if ($main[0].ProcessId -ne $setup.processId) { throw 'Doubao process changed' }
  Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
public static class AtelierDoubaoRestart {
  [StructLayout(LayoutKind.Sequential)] public struct UniqueProcess { public int pid; public System.Runtime.InteropServices.ComTypes.FILETIME started; }
  [DllImport("rstrtmgr.dll", CharSet=CharSet.Unicode)] static extern int RmStartSession(out uint session, uint flags, StringBuilder key);
  [DllImport("rstrtmgr.dll", CharSet=CharSet.Unicode)] static extern int RmRegisterResources(uint session, uint files, string[] names, uint processes, UniqueProcess[] apps, uint services, string[] serviceNames);
  [DllImport("rstrtmgr.dll")] static extern int RmShutdown(uint session, uint flags, IntPtr callback);
  [DllImport("rstrtmgr.dll")] static extern int RmEndSession(uint session);
  public static void Stop(int pid) {
    uint session; int error = RmStartSession(out session, 0, new StringBuilder(33));
    if (error != 0) throw new Exception("Restart Manager start: " + error);
    try {
      long time = Process.GetProcessById(pid).StartTime.ToUniversalTime().ToFileTimeUtc();
      var app = new UniqueProcess { pid=pid, started=new System.Runtime.InteropServices.ComTypes.FILETIME { dwLowDateTime=unchecked((int)time), dwHighDateTime=unchecked((int)(time >> 32)) } };
      error = RmRegisterResources(session, 0, null, 1, new[] { app }, 0, null);
      if (error == 0) error = RmShutdown(session, 0, IntPtr.Zero);
      if (error != 0) throw new Exception("Doubao declined normal shutdown: " + error);
    } finally { RmEndSession(session); }
  }
}
'@
  [AtelierDoubaoRestart]::Stop([int]$setup.processId)
  '{}'
} elseif ($setup.operation -eq 'start' -or $setup.operation -eq 'start-debug') {
  if ($main.Count) { throw 'Doubao is already running' }
  $setupArgs = @('--user-data-dir="' + $setup.profile + '"')
  if ($setup.operation -eq 'start-debug') { $setupArgs += @('--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1') }
  $child = Start-Process -FilePath $exe -ArgumentList $setupArgs -WindowStyle Hidden -PassThru
  @{ processId=$child.Id } | ConvertTo-Json -Compress
} else { throw 'Unsupported operation' }
`;

export function doubaoNative(operation, details = {}) {
  if (process.platform !== 'win32') throw new Error('豆包自动配置目前支持 Windows 桌面版。');
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let output = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('豆包连接检查超时；未强制结束豆包。')); }, operation === 'evaluate' ? 60000 : 40000);
    child.stdout.on('data', data => { output += data; });
    child.stderr.resume();
    child.stdin.on('error', () => {});
    child.once('error', () => { clearTimeout(timer); reject(new Error('无法启动豆包配置助手。')); });
    child.once('close', code => {
      clearTimeout(timer);
      if (code) return reject(new Error(operation === 'stop'
        ? '豆包未能正常关闭，已停止配置；请在当前任务结束后重试。'
        : operation === 'evaluate'
        ? '豆包本机接口调用失败，请确认已登录豆包工作并重试。'
        : '未找到可用的豆包桌面版，或豆包正在切换进程；请确认已安装后重试。'));
      try { resolve(JSON.parse(output.trim().replace(/^\uFEFF/, ''))); }
      catch { reject(new Error('豆包配置助手返回无效结果。')); }
    });
    child.stdin.end(JSON.stringify({ operation, ...details }));
  });
}

