<#
.SYNOPSIS
  Installs or uninstalls the Custom Provider plugin (v2.6+ Rune / Psychoscript) for OpenCode Desktop, Web, and CLI.

.EXAMPLE
  .\install.ps1
  .\install.ps1 -Uninstall
  .\install.ps1 -ConfigDir "D:\custom\.config\opencode" -Quiet
#>
[CmdletBinding()]
param(
  [string]$ConfigDir = "",
  [switch]$Uninstall,
  [switch]$Quiet,
  [switch]$RestartOpenCode
)

$ErrorActionPreference = "Stop"

try {
  [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
} catch {
  # Non-interactive host may disallow changing OutputEncoding
}

function Write-Info([string]$msg) {
  if (-not $Quiet) { Write-Host $msg }
}

function Write-Ok([string]$msg) {
  if (-not $Quiet) { Write-Host $msg -ForegroundColor Green }
}

function Write-Warn([string]$msg) {
  if (-not $Quiet) { Write-Host $msg -ForegroundColor Yellow }
}

function Resolve-OpenCodeConfigDir([string]$ExplicitDir) {
  $userHome = if ($env:USERPROFILE) { $env:USERPROFILE } else { $HOME }
  if ($ExplicitDir -and $ExplicitDir.Trim()) {
    return [System.IO.Path]::GetFullPath($ExplicitDir.Trim())
  }
  if ($env:OPENCODE_CONFIG_DIR -and $env:OPENCODE_CONFIG_DIR.Trim()) {
    return [System.IO.Path]::GetFullPath($env:OPENCODE_CONFIG_DIR.Trim())
  }
  if ($env:XDG_CONFIG_HOME -and $env:XDG_CONFIG_HOME.Trim()) {
    return Join-Path ([System.IO.Path]::GetFullPath($env:XDG_CONFIG_HOME.Trim())) "opencode"
  }
  return Join-Path (Join-Path $userHome ".config") "opencode"
}

function Find-OpenCodeDesktopExe {
  try {
    $running = Get-Process -Name "opencode-desktop", "OpenCode" -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($running -and $running.Path -and (Test-Path -LiteralPath $running.Path)) {
      return $running.Path
    }
  } catch {
    # Ignore restricted process path inspection
  }
  if ($env:LOCALAPPDATA) {
    $candidates = @(
      (Join-Path $env:LOCALAPPDATA "Programs\ai.opencode.desktop\opencode-desktop.exe"),
      (Join-Path $env:LOCALAPPDATA "Programs\opencode-desktop\opencode-desktop.exe"),
      (Join-Path $env:LOCALAPPDATA "Programs\@opencode-aidesktop\OpenCode.exe"),
      (Join-Path $env:LOCALAPPDATA "Programs\OpenCode\OpenCode.exe")
    )
    foreach ($candidate in $candidates) {
      if (Test-Path -LiteralPath $candidate) {
        return $candidate
      }
    }
  }
  return $null
}

$OpenCodeConfigDir = Resolve-OpenCodeConfigDir -ExplicitDir $ConfigDir
$PluginsDir = Join-Path $OpenCodeConfigDir "plugins"
$TargetDir = Join-Path $PluginsDir "custom-provider"

Write-Info ""
Write-Info "╔══════════════════════════════════════════════════════╗"
Write-Info "║   OpenCode Custom Provider Installer (v2.6+ Rune)    ║"
Write-Info "╚══════════════════════════════════════════════════════╝"
Write-Info "  Config dir : $OpenCodeConfigDir"
Write-Info "  Target dir : $TargetDir"
Write-Info ""

if ($Uninstall) {
  if (Test-Path -LiteralPath $TargetDir) {
    Remove-Item -LiteralPath $TargetDir -Recurse -Force
    Write-Ok "[OK] Uninstalled custom-provider plugin from:"
    Write-Ok "     $TargetDir"
  } else {
    Write-Warn "[INFO] Plugin is not installed at: $TargetDir"
  }

  $runningProcs = Get-Process -Name "opencode-desktop", "OpenCode", "opencode-cli" -ErrorAction SilentlyContinue
  if ($runningProcs) {
    Write-Warn ""
    Write-Warn "OpenCode is currently running. Restart it (Quit from System Tray) to apply removal."
  }
  exit 0
}

# Locate source plugin directory (.\plugin or script root)
$PluginSrcDir = $null
foreach ($candidate in @((Join-Path $PSScriptRoot "plugin"), $PSScriptRoot)) {
  if (Test-Path -LiteralPath (Join-Path $candidate "gui\plugin.toml")) {
    $PluginSrcDir = $candidate
    break
  }
}

$RequiredFiles = @(
  "package.json",
  "index.js",
  "rpc.js",
  "gui\plugin.toml",
  "gui\init.js"
)
$OptionalFiles = @(
  "gui\icons\providers.svg"
)

if (-not $PluginSrcDir) {
  throw "Could not find OpenCode v2.6+ plugin files (package.json, index.js, rpc.js, gui\plugin.toml, gui\init.js) next to install.ps1. If you opened a ZIP file without extracting it, extract all files first and try again."
}

Write-Info "[1/3] Validating plugin package..."
foreach ($rel in $RequiredFiles) {
  $srcFile = Join-Path $PluginSrcDir $rel
  if (-not (Test-Path -LiteralPath $srcFile)) {
    throw "Required plugin file missing: $srcFile"
  }
  if ((Get-Item -LiteralPath $srcFile).Length -le 0) {
    throw "Required plugin file is empty: $srcFile"
  }
}

$pkgMeta = Get-Content -LiteralPath (Join-Path $PluginSrcDir "package.json") -Raw -Encoding UTF8 | ConvertFrom-Json
$pluginVersion = if ($pkgMeta.version) { [string]$pkgMeta.version } else { "2.1.0" }
$isUpgrade = Test-Path -LiteralPath $TargetDir

New-Item -ItemType Directory -Path $TargetDir -Force | Out-Null

Write-Info "[2/3] Installing plugin files & cleaning legacy Electron bundle..."
$staleLegacy = Join-Path $TargetDir "gui-experimental.cjs"
if (Test-Path -LiteralPath $staleLegacy) {
  Remove-Item -LiteralPath $staleLegacy -Force -ErrorAction SilentlyContinue
  Write-Info "      • Removed legacy Electron bundle: gui-experimental.cjs"
}

$FilesToCopy = @($RequiredFiles)
foreach ($rel in $OptionalFiles) {
  if (Test-Path -LiteralPath (Join-Path $PluginSrcDir $rel)) {
    $FilesToCopy += $rel
  }
}

foreach ($rel in $FilesToCopy) {
  $srcFile = Join-Path $PluginSrcDir $rel
  $dstFile = Join-Path $TargetDir $rel
  $dstParent = Split-Path -Parent $dstFile
  if (-not (Test-Path -LiteralPath $dstParent)) {
    New-Item -ItemType Directory -Path $dstParent -Force | Out-Null
  }
  Copy-Item -LiteralPath $srcFile -Destination $dstFile -Force
  try {
    Unblock-File -LiteralPath $dstFile -ErrorAction SilentlyContinue
  } catch {
    # Non-fatal if filesystem doesn't support Zone.Identifier streams
  }
}

Write-Info "[3/3] Verifying installation integrity..."
foreach ($rel in $FilesToCopy) {
  $dstFile = Join-Path $TargetDir $rel
  $srcLen = (Get-Item -LiteralPath (Join-Path $PluginSrcDir $rel)).Length
  if (-not (Test-Path -LiteralPath $dstFile)) {
    throw "Verification failed: missing copied file $dstFile"
  }
  $dstLen = (Get-Item -LiteralPath $dstFile).Length
  if ($dstLen -ne $srcLen) {
    throw "Verification failed: size mismatch for $rel (expected $srcLen, got $dstLen)"
  }
}

$actionWord = if ($isUpgrade) { "Updated" } else { "Installed" }
Write-Ok "[OK] $actionWord Custom Provider plugin v$pluginVersion"
Write-Ok "     Location: $TargetDir"

# Check if user's opencode config defines a conflicting explicit custom-provider path
foreach ($cfgName in @("opencode.jsonc", "opencode.json")) {
  $cfgPath = Join-Path $OpenCodeConfigDir $cfgName
  if (Test-Path -LiteralPath $cfgPath) {
    $rawCfg = Get-Content -LiteralPath $cfgPath -Raw -Encoding UTF8 -ErrorAction SilentlyContinue
    if ($rawCfg -and ($rawCfg -match '"plugins?"\s*:') -and ($rawCfg -match 'custom-provider') -and ($rawCfg -notmatch 'plugins[/\\]+custom-provider')) {
      Write-Warn ""
      Write-Warn "[NOTE] Found an explicit custom-provider entry in $cfgPath."
      Write-Warn "       If the old version still loads, remove the stale path from the `"plugins`" / `"plugin`" array."
    }
    break
  }
}

$desktopExe = Find-OpenCodeDesktopExe
$runningOpenCode = Get-Process -Name "opencode-desktop", "OpenCode", "opencode-cli" -ErrorAction SilentlyContinue

if ($runningOpenCode) {
  $shouldRestart = [bool]$RestartOpenCode
  if (-not $shouldRestart -and -not $Quiet -and [Environment]::UserInteractive -and -not [Console]::IsInputRedirected) {
    Write-Info ""
    $answer = Read-Host "OpenCode is currently running. Restart OpenCode Desktop now to load the plugin? [y/N]"
    if ($answer -match '^(y|yes)$') {
      $shouldRestart = $true
    }
  }

  if ($shouldRestart) {
    Write-Info "Stopping running OpenCode processes..."
    Get-Process -Name "opencode-desktop", "OpenCode", "opencode-cli" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 1200
    if ($desktopExe -and (Test-Path -LiteralPath $desktopExe)) {
      Write-Info "Starting OpenCode Desktop..."
      Start-Process -FilePath $desktopExe | Out-Null
      Write-Ok "[OK] OpenCode Desktop restarted!"
    } else {
      Write-Ok "[OK] Stopped background OpenCode processes. Launch OpenCode again to activate."
    }
  } else {
    Write-Warn ""
    Write-Warn "IMPORTANT: OpenCode is currently running."
    Write-Warn "To activate the plugin, completely QUIT OpenCode Desktop"
    Write-Warn "(right-click the OpenCode icon in the System Tray -> Quit) and reopen it."
  }
} else {
  Write-Info ""
  Write-Info "Next step: Open OpenCode Desktop -> approve 'Enable plugin Custom Providers?' -> Settings -> Custom Providers"
}

Write-Info ""
Write-Info "Important (OpenCode v2.6+):"
Write-Info "  - On first launch, approve the permission prompt (capability: server-write)."
Write-Info "  - Manage or reload anytime in Settings -> Extensions -> Plugins."
Write-Info "  - Works on OpenCode Desktop (Rune), Web, and remote servers."
Write-Info ""
exit 0
