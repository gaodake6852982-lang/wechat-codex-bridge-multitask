param(
    [switch]$Login
)

$ErrorActionPreference = "Stop"
$workspace = "D:\wechat-codex-multitask-workspace"
$launcher = if ($Login) {
    Join-Path $workspace "scripts\switch-wechat-account.ps1"
} else {
    Join-Path $workspace "scripts\start-wechat-bridge.ps1"
}

Set-Location $workspace
& powershell -NoProfile -ExecutionPolicy Bypass -File $launcher
exit $LASTEXITCODE
