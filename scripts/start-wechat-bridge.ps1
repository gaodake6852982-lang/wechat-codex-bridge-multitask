$ErrorActionPreference = "Stop"

$workspace = "D:\wechat-codex-multitask-workspace"
$runtimeDir = Join-Path $workspace "runtime"
$nodeExe = "D:\software\nodejs\node.exe"
$runnerScript = Join-Path $workspace "scripts\run-wechat-codex.mjs"
$lockPath = Join-Path $runtimeDir "bridge-instance.lock.json"
$profilePath = Join-Path $runtimeDir "window-profile.json"
$launchLog = Join-Path $runtimeDir "launcher.log"

New-Item -ItemType Directory -Force -Path $runtimeDir | Out-Null

function Write-LaunchLog {
  param([string]$Message)
  $timestamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
  Add-Content -LiteralPath $launchLog -Value "[$timestamp] $Message" -Encoding UTF8
}

function Stop-ExistingBackend {
  $runnerEscaped = [Regex]::Escape([System.IO.Path]::GetFullPath($runnerScript))
  $launcherEscaped = [Regex]::Escape([System.IO.Path]::GetFullPath($PSCommandPath))
  $currentPid = $PID

  $processes = Get-CimInstance Win32_Process
  $runnerTargets = $processes | Where-Object {
    $_.ProcessId -ne $currentPid -and $_.CommandLine -and $_.CommandLine -match $runnerEscaped
  }
  $launcherTargets = $processes | Where-Object {
    $_.ProcessId -ne $currentPid -and $_.CommandLine -and $_.CommandLine -match $launcherEscaped
  }

  $idsToStop = New-Object System.Collections.Generic.HashSet[int]

  if (Test-Path -LiteralPath $lockPath) {
    try {
      $lock = Get-Content -LiteralPath $lockPath -Raw -Encoding UTF8 | ConvertFrom-Json
      $lockPid = [int]($lock.pid)
      if ($lockPid -gt 0 -and $lockPid -ne $currentPid) {
        $lockedProcess = $processes | Where-Object { $_.ProcessId -eq $lockPid }
        if ($lockedProcess -and $lockedProcess.CommandLine -and $lockedProcess.CommandLine -match 'run-wechat-codex\.mjs') {
          [void]$idsToStop.Add($lockPid)
          if ($lockedProcess.ParentProcessId) {
            [void]$idsToStop.Add([int]$lockedProcess.ParentProcessId)
          }
        }
      }
    } catch {
      Write-LaunchLog "Failed to read bridge lock: $($_.Exception.Message)"
    }
  }

  foreach ($target in $runnerTargets) {
    [void]$idsToStop.Add([int]$target.ProcessId)
    if ($target.ParentProcessId) {
      [void]$idsToStop.Add([int]$target.ParentProcessId)
    }
  }

  foreach ($target in $launcherTargets) {
    [void]$idsToStop.Add([int]$target.ProcessId)
    if ($target.ParentProcessId) {
      [void]$idsToStop.Add([int]$target.ParentProcessId)
    }
  }

  foreach ($targetId in ($idsToStop | Sort-Object -Descending)) {
    if ($targetId -ne $currentPid) {
      Stop-Process -Id $targetId -Force -ErrorAction SilentlyContinue
    }
  }

  $deadline = (Get-Date).AddSeconds(8)
  do {
    Start-Sleep -Milliseconds 250
    $remaining = Get-CimInstance Win32_Process | Where-Object {
      $_.ProcessId -ne $currentPid -and $_.CommandLine -and (
        $_.CommandLine -match $runnerEscaped -or $_.CommandLine -match $launcherEscaped
      )
    }
  } while ($remaining -and (Get-Date) -lt $deadline)
}

function Get-SavedWindowLabel {
  if (-not (Test-Path -LiteralPath $profilePath)) {
    return ""
  }
  try {
    $profile = Get-Content -LiteralPath $profilePath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($null -ne $profile -and $null -ne $profile.label) {
      return [string]$profile.label
    }
    return ""
  } catch {
    Write-LaunchLog "Failed to read window profile: $($_.Exception.Message)"
    return ""
  }
}

Write-LaunchLog "Launcher start: normal startup"
Stop-ExistingBackend

$windowLabel = Get-SavedWindowLabel
$startTs = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
$titleParts = @("WeChat MultiTask Bridge")
if ($windowLabel) {
  $titleParts += $windowLabel
}
$titleParts += $startTs
$host.UI.RawUI.WindowTitle = ($titleParts -join " | ")

Write-Host "Starting WeChat ACP with Codex..."
Write-Host "Workspace: $workspace"
if ($windowLabel) {
  Write-Host "Window Label: $windowLabel"
}
Write-Host "Console: $($host.UI.RawUI.WindowTitle)"
Write-Host ""

if (-not (Test-Path -LiteralPath $nodeExe)) {
  Write-Host "Node executable not found: $nodeExe"
  Write-LaunchLog "Node executable not found: $nodeExe"
  Read-Host "Press Enter to close"
  exit 1
}

Write-LaunchLog "Launching backend with label=$windowLabel"
& $nodeExe $runnerScript
$exitCode = $LASTEXITCODE
Write-LaunchLog "Backend exited with code $exitCode"

if ($exitCode -ne 0) {
  Write-Host ""
  Write-Host "Backend exited with code $exitCode"
  Write-Host "Check runtime\\launcher.log and runtime\\bridge.log for details."
  Read-Host "Press Enter to close"
  exit $exitCode
}
