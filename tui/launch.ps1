# Will this bridge fail? One file that runs the simulator in your terminal and leaves nothing behind.
#
#   .\bridge.ps1            start it (options: .\bridge.ps1 --help)
#
# It uses Node, Bun or Deno if you have one. If not, it borrows a 2 MB runtime, checks it against
# a known SHA-256, and deletes it when you quit. It never installs, never asks for administrator
# rights and never touches the registry, PATH or a package manager.
#
# Copyright (c) 2026 crydajam. MIT License: https://github.com/crydajam/BridgeFailureSimulator/blob/main/LICENSE
# Built by tui/build.mjs. Edit the files in tui/, not this one.

& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'      # the progress bar makes downloads many times slower
  $options = $args
  $app = @'
%APP%
'@

  if ($env:OS -ne 'Windows_NT') { Write-Host 'bridge: this file is for Windows. Use bridge.sh here.'; return }

  $temp = [IO.Path]::GetTempPath()
  # Folders left by a window that was closed: the process that made them is gone.
  Get-ChildItem -LiteralPath $temp -Directory -Filter 'bridge-sim.*' -ErrorAction SilentlyContinue | ForEach-Object {
    if ($_.Name -match '^bridge-sim\.(\d+)\.[0-9a-f]{8}$' -and -not (Get-Process -Id $Matches[1] -ErrorAction SilentlyContinue)) {
      Remove-Item -LiteralPath $_.FullName -Recurse -Force -ErrorAction SilentlyContinue
    }
  }
  $dir = Join-Path $temp ('bridge-sim.{0}.{1}' -f $PID, [guid]::NewGuid().ToString('N').Substring(0, 8))

  # This script can run inside your own session, so every setting it changes is put back.
  $names = 'NODE_OPTIONS', 'NODE_COMPILE_CACHE', 'NODE_DISABLE_COMPILE_CACHE', 'BUN_OPTIONS', 'BUN_RUNTIME_TRANSPILER_CACHE_PATH', 'DO_NOT_TRACK',
    'DENO_DIR', 'DENO_NO_UPDATE_CHECK', 'BRIDGE_SYSTEM', 'BRIDGE_DIR', 'BRIDGE_RAM', 'BRIDGE_FETCHED', 'BRIDGE_OS', 'BRIDGE_RUNTIME_PATH', 'BRIDGE_ASCII'
  $before = @{}
  foreach ($n in $names) { $before[$n] = [Environment]::GetEnvironmentVariable($n) }
  $encoding = [Console]::OutputEncoding

  try {
    $null = New-Item -ItemType Directory -Path $dir
    $script = Join-Path $dir 'bridge.mjs'
    [IO.File]::WriteAllText($script, $app)
    [Console]::OutputEncoding = New-Object Text.UTF8Encoding $false

    # Runtimes keep caches in your profile unless told not to.
    $env:NODE_OPTIONS = $null; $env:NODE_COMPILE_CACHE = $null; $env:BUN_OPTIONS = $null
    $env:NODE_DISABLE_COMPILE_CACHE = '1'; $env:BUN_RUNTIME_TRANSPILER_CACHE_PATH = '0'; $env:DO_NOT_TRACK = '1'
    $env:DENO_DIR = Join-Path $dir 'deno'; $env:DENO_NO_UPDATE_CHECK = '1'

    $lead = @{
      node = @($script); bun = @('run', $script); quickjs = @($script)
      deno = @('run', '--quiet', '--no-config', '--no-lock', '--no-prompt', '--allow-env', "--allow-read=$dir", '--allow-write=.', $script)
    }
    # A runtime counts only if it gets known answers right. This skips broken shims and old versions.
    $works = {
      param($path, $kind)
      $ErrorActionPreference = 'Continue'
      $first = $lead[$kind]
      try { "$(& $path @first --check 2>$null)".Trim() -eq 'ok' } catch { $false }
    }

    $want = if ($env:BRIDGE_RUNTIME) { $env:BRIDGE_RUNTIME } else { 'auto' }
    if ($want -notin 'auto', 'node', 'bun', 'deno', 'quickjs') { throw 'BRIDGE_RUNTIME must be node, bun, deno or quickjs' }
    $runtime = $null; $kind = $null; $fetched = ''
    foreach ($k in 'node', 'bun', 'deno') {
      if ($want -ne 'auto' -and $want -ne $k) { continue }
      $found = Get-Command $k -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($found -and (& $works $found.Source $k)) { $runtime = $found.Source; $kind = $k; break }
    }

    $cpu = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
    if (-not $runtime) {
      if ($want -notin 'auto', 'quickjs') { throw "$want is not installed, or could not run the app" }
      $kind = 'quickjs'
      # Windows on Arm runs the 32-bit build on every version, so it uses that one.
      if ($cpu -eq 'AMD64') { %PS_X64% } else { %PS_X86% }
      $runtime = Join-Path $dir 'qjs.exe'
      Write-Host 'Borrowing a small runtime until you quit...'
      [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
      Invoke-WebRequest -UseBasicParsing -Uri "%BASE%/$file" -OutFile $runtime
      # Not Get-FileHash: Windows PowerShell can't find it when started from a newer PowerShell.
      $hasher = [Security.Cryptography.SHA256]::Create()
      $sum = -join ($hasher.ComputeHash([IO.File]::ReadAllBytes($runtime)) | ForEach-Object { $_.ToString('x2') })
      if ($sum -ne $sha) { throw 'the download does not match its known checksum, so it was not run' }
      if (-not (& $works $runtime $kind)) { throw 'the borrowed runtime does not work on this system' }
      $fetched = (Get-Item -LiteralPath $runtime).Length
    }

    $env:BRIDGE_SYSTEM = "Windows $([Environment]::OSVersion.Version), $cpu"
    $env:BRIDGE_DIR = $dir; $env:BRIDGE_RAM = $null; $env:BRIDGE_FETCHED = "$fetched"; $env:BRIDGE_OS = 'windows'; $env:BRIDGE_RUNTIME_PATH = $runtime
    # Fonts in the older console window have no braille. Windows Terminal and editors do.
    if (-not $env:BRIDGE_ASCII -and -not $env:WT_SESSION -and -not $env:TERM_PROGRAM) { $env:BRIDGE_ASCII = '1' }

    $ErrorActionPreference = 'Continue'
    $first = $lead[$kind]
    & $runtime @first @options
  }
  catch { Write-Host "bridge: $($_.Exception.Message)" -ForegroundColor Red }
  finally {
    try { [Console]::OutputEncoding = $encoding } catch { }
    foreach ($n in $names) { [Environment]::SetEnvironmentVariable($n, $before[$n]) }
    # Windows can hold a program file for a moment after it ends.
    for ($i = 0; $i -lt 20 -and (Test-Path -LiteralPath $dir); $i++) {
      Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue
      if (Test-Path -LiteralPath $dir) { Start-Sleep -Milliseconds 100 }
    }
  }
} @args
