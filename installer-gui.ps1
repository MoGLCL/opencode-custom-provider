<#
.SYNOPSIS
  Modern Dark-Mode WPF GUI Installer & Universal Provider Configurator for OpenCode Custom Provider (v2.6+ Rune / Psychoscript).
#>
[CmdletBinding()]
param(
  [string]$ConfigDir = "",
  [ValidateSet("Install", "Uninstall", "Setup", "WhatsNew")]
  [string]$InitialTab = "Install"
)

$ErrorActionPreference = "Stop"

try {
  Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase, System.Windows.Forms
} catch {
  [System.Windows.Forms.MessageBox]::Show(
    "Failed to initialize WPF UI: $($_.Exception.Message)",
    "OpenCode Custom Provider Installer",
    [System.Windows.Forms.MessageBoxButtons]::OK,
    [System.Windows.Forms.MessageBoxIcon]::Error
  ) | Out-Null
  exit 1
}

try {
  $tlsFlags = [System.Net.SecurityProtocolType]::Tls12
  try {
    $tlsFlags = $tlsFlags -bor ([Enum]::Parse([System.Net.SecurityProtocolType], "Tls13"))
  } catch { }
  [System.Net.ServicePointManager]::SecurityProtocol = $tlsFlags
} catch { }

# ---------------------------------------------------------------------------
# Helpers: Paths, OpenCode Version Detection, JSONC & Config Persistence
# ---------------------------------------------------------------------------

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
  } catch { }
  if ($env:LOCALAPPDATA) {
    $candidates = @(
      (Join-Path $env:LOCALAPPDATA "Programs\ai.opencode.desktop\opencode-desktop.exe"),
      (Join-Path $env:LOCALAPPDATA "Programs\opencode-desktop\opencode-desktop.exe"),
      (Join-Path $env:LOCALAPPDATA "Programs\@opencode-aidesktop\OpenCode.exe"),
      (Join-Path $env:LOCALAPPDATA "Programs\OpenCode\OpenCode.exe")
    )
    foreach ($c in $candidates) {
      if (Test-Path -LiteralPath $c) { return $c }
    }
  }
  return $null
}

function Read-VersionFromAsar([string]$AsarPath) {
  if (-not $AsarPath -or -not (Test-Path -LiteralPath $AsarPath)) { return $null }
  $fs = $null
  $br = $null
  try {
    $fs = [System.IO.File]::OpenRead($AsarPath)
    $br = New-Object System.IO.BinaryReader($fs)
    $hdr = $br.ReadBytes(16)
    if ($hdr.Length -lt 16) { return $null }
    $headerSize = [BitConverter]::ToUInt32($hdr, 4) + 8
    $jsonLen = [BitConverter]::ToUInt32($hdr, 12)
    if ($jsonLen -gt 32MB) { return $null }
    $jsonBytes = $br.ReadBytes([int]$jsonLen)
    $tree = [System.Text.Encoding]::UTF8.GetString($jsonBytes) | ConvertFrom-Json
    $pkgNode = $tree.files.'package.json'
    if (-not $pkgNode) { return $null }
    $offset = [int64]$headerSize + [int64]$pkgNode.offset
    $size = [int]$pkgNode.size
    if ($size -le 0 -or $size -gt 2MB) { return $null }
    $fs.Position = $offset
    $pkgBytes = $br.ReadBytes($size)
    $pkg = [System.Text.Encoding]::UTF8.GetString($pkgBytes) | ConvertFrom-Json
    return [string]$pkg.version
  } catch {
    return $null
  } finally {
    if ($br) { $br.Dispose() }
    if ($fs) { $fs.Dispose() }
  }
}

function Get-OpenCodeVersionInfo([string]$DesktopExe) {
  $verStr = $null
  $isRune = $false
  if ($DesktopExe) {
    $exeDir = Split-Path -Parent $DesktopExe
    $cliVerFile = Join-Path $exeDir "opencode-cli.version"
    if (Test-Path -LiteralPath $cliVerFile) {
      $isRune = $true
      try {
        $rawVer = (Get-Content -LiteralPath $cliVerFile -Raw -Encoding UTF8).Trim()
        if ($rawVer -match '(\d+\.\d+\.\d+)') { $verStr = $Matches[1] }
      } catch { }
    }
    if (-not $verStr) {
      $cliExe = Join-Path $exeDir "opencode-cli.exe"
      if (Test-Path -LiteralPath $cliExe) {
        $isRune = $true
        try {
          $out = & $cliExe --version 2>$null
          if ($out -match '(\d+\.\d+\.\d+)') { $verStr = $Matches[1] }
        } catch { }
      }
    }
    if (-not $verStr) {
      $asarPath = Join-Path $exeDir "resources\app.asar"
      $verStr = Read-VersionFromAsar $asarPath
    }
    if (-not $verStr -and -not $isRune) {
      try {
        $fvi = [System.Diagnostics.FileVersionInfo]::GetVersionInfo($DesktopExe)
        if ($fvi.ProductVersion) { $verStr = $fvi.ProductVersion.Trim() }
      } catch { }
    }
  }
  if (-not $verStr -and $env:APPDATA) {
    $runeRoots = Get-ChildItem -LiteralPath $env:APPDATA -Directory -Filter "rune-opencode*" -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending
    foreach ($rr in $runeRoots) {
      $cliRoot = Join-Path $rr.FullName "cli"
      if (Test-Path -LiteralPath $cliRoot) {
        $dirs = Get-ChildItem -LiteralPath $cliRoot -Directory -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending
        foreach ($d in $dirs) {
          if ($d.Name -match '^(\d+\.\d+\.\d+)') {
            $verStr = $Matches[1]
            $isRune = $true
            break
          }
        }
      }
      if ($verStr) { break }
    }
  }
  if (-not $verStr -and $env:APPDATA) {
    $cliRoot = Join-Path $env:APPDATA "ai.opencode.desktop\cli"
    if (Test-Path -LiteralPath $cliRoot) {
      $dirs = Get-ChildItem -LiteralPath $cliRoot -Directory -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending
      foreach ($d in $dirs) {
        if ($d.Name -match '^(\d+\.\d+\.\d+)') {
          $verStr = $Matches[1]
          break
        }
      }
    }
  }
  if (-not $verStr) {
    try {
      $cmd = Get-Command "opencode" -ErrorAction SilentlyContinue
      if ($cmd) {
        $out = & $cmd.Source --version 2>$null
        if ($out -match '(\d+\.\d+\.\d+)') { $verStr = $Matches[1] }
      }
    } catch { }
  }

  $parsed = $null
  if ($verStr -and ($verStr -match '(\d+)\.(\d+)\.(\d+)')) {
    $parsed = [version]::new([int]$Matches[1], [int]$Matches[2], [int]$Matches[3])
  }
  return [pscustomobject]@{
    RawVersion        = $verStr
    Parsed            = $parsed
    DesktopExe        = $DesktopExe
    IsRune            = $isRune
    SupportsGuiPlugin = if ($parsed) { $parsed -ge [version]"2.6.0" } else { $null }
    IsLegacyElectron  = if ($parsed) { $parsed -ge [version]"2.2.0" -and $parsed -lt [version]"2.6.0" } else { $false }
    IsLegacyV1        = if ($parsed) { $parsed.Major -lt 2 } else { $false }
  }
}

function Strip-Jsonc([string]$RawText) {
  if ([string]::IsNullOrWhiteSpace($RawText)) { return "{}" }
  $sb = New-Object System.Text.StringBuilder($RawText.Length)
  $inStr = $false
  $esc = $false
  $i = 0
  $len = $RawText.Length
  while ($i -lt $len) {
    $ch = $RawText[$i]
    $next = if ($i + 1 -lt $len) { $RawText[$i + 1] } else { [char]0 }
    if ($inStr) {
      [void]$sb.Append($ch)
      if ($esc) { $esc = $false }
      elseif ($ch -eq '\') { $esc = $true }
      elseif ($ch -eq '"') { $inStr = $false }
      $i++
      continue
    }
    if ($ch -eq '"') {
      $inStr = $true
      [void]$sb.Append($ch)
      $i++
      continue
    }
    if ($ch -eq '/' -and $next -eq '/') {
      $i += 2
      while ($i -lt $len -and $RawText[$i] -ne "`n") { $i++ }
      continue
    }
    if ($ch -eq '/' -and $next -eq '*') {
      $i += 2
      while ($i + 1 -lt $len -and -not ($RawText[$i] -eq '*' -and $RawText[$i + 1] -eq '/')) { $i++ }
      $i += 2
      continue
    }
    [void]$sb.Append($ch)
    $i++
  }

  $stripped = $sb.ToString()
  $out = New-Object System.Text.StringBuilder($stripped.Length)
  $inStr = $false
  $esc = $false
  $sLen = $stripped.Length
  for ($i = 0; $i -lt $sLen; $i++) {
    $ch = $stripped[$i]
    if ($inStr) {
      [void]$out.Append($ch)
      if ($esc) { $esc = $false }
      elseif ($ch -eq '\') { $esc = $true }
      elseif ($ch -eq '"') { $inStr = $false }
      continue
    }
    if ($ch -eq '"') {
      $inStr = $true
      [void]$out.Append($ch)
      continue
    }
    if ($ch -eq ',') {
      $j = $i + 1
      while ($j -lt $sLen -and [char]::IsWhiteSpace($stripped[$j])) { $j++ }
      if ($j -lt $sLen -and ($stripped[$j] -eq '}' -or $stripped[$j] -eq ']')) {
        continue
      }
    }
    [void]$out.Append($ch)
  }
  $res = $out.ToString().Trim()
  if (-not $res) { return "{}" }
  return $res
}

function ConvertTo-OrderedHashtable($Obj) {
  if ($null -eq $Obj) { return $null }
  if ($Obj -is [System.Collections.IDictionary]) {
    $ht = [ordered]@{}
    foreach ($k in $Obj.Keys) { $ht[$k] = ConvertTo-OrderedHashtable $Obj[$k] }
    return $ht
  }
  if ($Obj -is [pscustomobject]) {
    $ht = [ordered]@{}
    foreach ($p in $Obj.PSObject.Properties) { $ht[$p.Name] = ConvertTo-OrderedHashtable $p.Value }
    return $ht
  }
  if ($Obj -is [System.Collections.IEnumerable] -and -not ($Obj -is [string])) {
    $list = New-Object System.Collections.ArrayList
    foreach ($item in $Obj) { [void]$list.Add((ConvertTo-OrderedHashtable $item)) }
    return ,$list
  }
  return $Obj
}

function Resolve-ConfigFilePath([string]$CfgDir) {
  $jsonc = Join-Path $CfgDir "opencode.jsonc"
  $json = Join-Path $CfgDir "opencode.json"
  if (Test-Path -LiteralPath $jsonc) { return $jsonc }
  if (Test-Path -LiteralPath $json) { return $json }
  return $jsonc
}

function Read-OpenCodeConfig([string]$FilePath) {
  if (-not (Test-Path -LiteralPath $FilePath)) {
    return [ordered]@{ '$schema' = "https://opencode.ai/config.json" }
  }
  $raw = Get-Content -LiteralPath $FilePath -Raw -Encoding UTF8
  if ([string]::IsNullOrWhiteSpace($raw)) {
    return [ordered]@{ '$schema' = "https://opencode.ai/config.json" }
  }
  $cleanJson = Strip-Jsonc $raw
  $parsed = $cleanJson | ConvertFrom-Json
  return ConvertTo-OrderedHashtable $parsed
}

function Write-OpenCodeConfig([string]$FilePath, $CfgObj) {
  $dir = Split-Path -Parent $FilePath
  if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  if (-not $CfgObj.Contains('$schema')) { $CfgObj['$schema'] = "https://opencode.ai/config.json" }
  $json = ($CfgObj | ConvertTo-Json -Depth 20) + "`n"
  $tmp = "$FilePath.$PID.$([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()).tmp"
  [System.IO.File]::WriteAllText($tmp, $json, [System.Text.UTF8Encoding]::new($false))
  Move-Item -LiteralPath $tmp -Destination $FilePath -Force
}

function Parse-TokenInput([string]$RawVal) {
  $s = ($RawVal -replace ',', '').Trim().ToLowerInvariant()
  if (-not $s) { return $null }
  if ($s -match '^(\d+(?:\.\d+)?)\s*([km])?$') {
    $base = [double]$Matches[1]
    if ($base -le 0) { return $null }
    $mult = switch ($Matches[2]) {
      "m" { 1000000 }
      "k" { 1000 }
      default { 1 }
    }
    return [int][Math]::Truncate($base * $mult)
  }
  return $null
}

function Slugify-ProviderId([string]$Val) {
  $s = ([string]$Val).Trim().ToLowerInvariant()
  $s = $s -replace '[^a-z0-9._-]+', '-'
  return $s.Trim('-')
}

function Normalize-BaseUrl([string]$RawUrl) {
  $clean = ([string]$RawUrl).Trim().TrimEnd('/')
  if (-not $clean) { return "" }
  $clean = $clean -replace '/(?:chat/completions|responses|messages|models)$', ''
  return $clean.TrimEnd('/')
}

function Resolve-PluginSourceDir {
  foreach ($cand in @((Join-Path $PSScriptRoot "plugin"), $PSScriptRoot)) {
    if (Test-Path -LiteralPath (Join-Path $cand "gui\plugin.toml")) {
      return $cand
    }
  }
  return $null
}

function Set-Brush($Element, [string]$PropertyName, [string]$HexColor) {
  $brush = [System.Windows.Media.BrushConverter]::new().ConvertFromString($HexColor)
  $Element.$PropertyName = $brush
}

# ---------------------------------------------------------------------------
# Protocol Presets for Direct Config Setup
# ---------------------------------------------------------------------------

$ProtocolPresets = @(
  [pscustomobject]@{ Id = "openai-compatible"; Label = "OpenAI Compatible (Chat Completions)"; PkgV2 = "@opencode/ai/providers/openai-compatible"; PkgV1 = "@ai-sdk/openai-compatible" },
  [pscustomobject]@{ Id = "openai-compatible-responses"; Label = "OpenAI Compatible (Responses API)"; PkgV2 = "@opencode/ai/providers/openai-compatible/responses"; PkgV1 = "@ai-sdk/openai-compatible" },
  [pscustomobject]@{ Id = "anthropic-compatible"; Label = "Anthropic Compatible (Messages API)"; PkgV2 = "@opencode/ai/providers/anthropic-compatible"; PkgV1 = "@ai-sdk/anthropic" },
  [pscustomobject]@{ Id = "anthropic"; Label = "Anthropic Official Format"; PkgV2 = "@opencode/ai/providers/anthropic"; PkgV1 = "@ai-sdk/anthropic" },
  [pscustomobject]@{ Id = "openai"; Label = "OpenAI Official Format"; PkgV2 = "@opencode/ai/providers/openai"; PkgV1 = "@ai-sdk/openai" },
  [pscustomobject]@{ Id = "openai-chat"; Label = "OpenAI Chat Completions"; PkgV2 = "@opencode/ai/providers/openai/chat"; PkgV1 = "@ai-sdk/openai" },
  [pscustomobject]@{ Id = "openai-responses"; Label = "OpenAI Responses API"; PkgV2 = "@opencode/ai/providers/openai/responses"; PkgV1 = "@ai-sdk/openai" },
  [pscustomobject]@{ Id = "google"; Label = "Google Gemini Compatible"; PkgV2 = "@opencode/ai/providers/google"; PkgV1 = "@ai-sdk/google" }
)

# ---------------------------------------------------------------------------
# Modern Frameless Dark-Mode WPF XAML UI
# ---------------------------------------------------------------------------

[xml]$xaml = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="OpenCode Custom Provider - Installer"
        Width="940" Height="740" MinWidth="800" MinHeight="620"
        WindowStartupLocation="CenterScreen"
        WindowStyle="None" AllowsTransparency="True" Background="Transparent"
        ResizeMode="CanResizeWithGrip"
        UseLayoutRounding="True" SnapsToDevicePixels="True"
        FontFamily="Segoe UI Variable Display, Segoe UI">
  <Window.Resources>
    <!-- Slim Modern ScrollBar -->
    <Style TargetType="ScrollBar">
      <Setter Property="Width" Value="7"/>
      <Setter Property="Background" Value="Transparent"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="ScrollBar">
            <Grid Background="Transparent" Margin="1,2">
              <Track x:Name="PART_Track" IsDirectionReversed="True">
                <Track.Thumb>
                  <Thumb>
                    <Thumb.Template>
                      <ControlTemplate TargetType="Thumb">
                        <Border Background="#2E3A4D" CornerRadius="3.5" Margin="0,2"/>
                      </ControlTemplate>
                    </Thumb.Template>
                  </Thumb>
                </Track.Thumb>
              </Track>
            </Grid>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>

    <!-- Inputs -->
    <Style TargetType="TextBox">
      <Setter Property="Background" Value="#0B0F17"/>
      <Setter Property="Foreground" Value="#E6EDF3"/>
      <Setter Property="CaretBrush" Value="#60A5FA"/>
      <Setter Property="BorderBrush" Value="#263244"/>
      <Setter Property="BorderThickness" Value="1"/>
      <Setter Property="Padding" Value="10,7"/>
      <Setter Property="FontSize" Value="12.5"/>
      <Setter Property="VerticalContentAlignment" Value="Center"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="TextBox">
            <Border x:Name="bd" Background="{TemplateBinding Background}"
                    BorderBrush="{TemplateBinding BorderBrush}"
                    BorderThickness="{TemplateBinding BorderThickness}"
                    CornerRadius="7">
              <ScrollViewer x:Name="PART_ContentHost" Margin="0"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True">
                <Setter TargetName="bd" Property="BorderBrush" Value="#3B4D67"/>
              </Trigger>
              <Trigger Property="IsKeyboardFocused" Value="True">
                <Setter TargetName="bd" Property="BorderBrush" Value="#3B82F6"/>
                <Setter TargetName="bd" Property="Background" Value="#0D1320"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>

    <Style TargetType="PasswordBox">
      <Setter Property="Background" Value="#0B0F17"/>
      <Setter Property="Foreground" Value="#E6EDF3"/>
      <Setter Property="CaretBrush" Value="#60A5FA"/>
      <Setter Property="BorderBrush" Value="#263244"/>
      <Setter Property="BorderThickness" Value="1"/>
      <Setter Property="Padding" Value="10,7"/>
      <Setter Property="FontSize" Value="12.5"/>
      <Setter Property="VerticalContentAlignment" Value="Center"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="PasswordBox">
            <Border x:Name="bd" Background="{TemplateBinding Background}"
                    BorderBrush="{TemplateBinding BorderBrush}"
                    BorderThickness="{TemplateBinding BorderThickness}"
                    CornerRadius="7">
              <ScrollViewer x:Name="PART_ContentHost" Margin="0"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True">
                <Setter TargetName="bd" Property="BorderBrush" Value="#3B4D67"/>
              </Trigger>
              <Trigger Property="IsKeyboardFocused" Value="True">
                <Setter TargetName="bd" Property="BorderBrush" Value="#3B82F6"/>
                <Setter TargetName="bd" Property="Background" Value="#0D1320"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>

    <!-- Custom Dark ComboBox -->
    <Style TargetType="ComboBoxItem">
      <Setter Property="Foreground" Value="#E6EDF3"/>
      <Setter Property="Background" Value="Transparent"/>
      <Setter Property="Padding" Value="10,7"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="ComboBoxItem">
            <Border x:Name="itemBd" Background="{TemplateBinding Background}" CornerRadius="5" Margin="3,1" Padding="{TemplateBinding Padding}">
              <ContentPresenter/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsHighlighted" Value="True">
                <Setter TargetName="itemBd" Property="Background" Value="#1E293B"/>
              </Trigger>
              <Trigger Property="IsSelected" Value="True">
                <Setter TargetName="itemBd" Property="Background" Value="#1D4ED8"/>
                <Setter Property="Foreground" Value="White"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>

    <Style TargetType="ComboBox">
      <Setter Property="Foreground" Value="#E6EDF3"/>
      <Setter Property="Background" Value="#0B0F17"/>
      <Setter Property="BorderBrush" Value="#263244"/>
      <Setter Property="BorderThickness" Value="1"/>
      <Setter Property="FontSize" Value="12.5"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="ComboBox">
            <Grid>
              <ToggleButton Focusable="False" ClickMode="Press"
                            IsChecked="{Binding IsDropDownOpen, Mode=TwoWay, RelativeSource={RelativeSource TemplatedParent}}">
                <ToggleButton.Template>
                  <ControlTemplate TargetType="ToggleButton">
                    <Border x:Name="cbBd" Background="#0B0F17" BorderBrush="#263244" BorderThickness="1" CornerRadius="7" Padding="10,7">
                      <Grid>
                        <Grid.ColumnDefinitions>
                          <ColumnDefinition Width="*"/>
                          <ColumnDefinition Width="20"/>
                        </Grid.ColumnDefinitions>
                        <Path Grid.Column="1" HorizontalAlignment="Right" VerticalAlignment="Center"
                              Data="M 0 0 L 4 4 L 8 0" Stroke="#8B9BB4" StrokeThickness="1.6" Fill="Transparent"/>
                      </Grid>
                    </Border>
                    <ControlTemplate.Triggers>
                      <Trigger Property="IsMouseOver" Value="True">
                        <Setter TargetName="cbBd" Property="BorderBrush" Value="#3B4D67"/>
                      </Trigger>
                      <Trigger Property="IsChecked" Value="True">
                        <Setter TargetName="cbBd" Property="BorderBrush" Value="#3B82F6"/>
                      </Trigger>
                    </ControlTemplate.Triggers>
                  </ControlTemplate>
                </ToggleButton.Template>
              </ToggleButton>
              <ContentPresenter x:Name="ContentSite" IsHitTestVisible="False"
                                Content="{TemplateBinding SelectionBoxItem}"
                                ContentTemplate="{TemplateBinding SelectionBoxItemTemplate}"
                                Margin="11,0,30,0" VerticalAlignment="Center" HorizontalAlignment="Left"/>
              <Popup x:Name="Popup" Placement="Bottom" IsOpen="{TemplateBinding IsDropDownOpen}"
                     AllowsTransparency="True" Focusable="False" PopupAnimation="Fade">
                <Border Background="#111827" BorderBrush="#2E3B52" BorderThickness="1" CornerRadius="8"
                        Margin="0,4,0,0" Padding="2" MinWidth="{TemplateBinding ActualWidth}" MaxHeight="260">
                  <ScrollViewer VerticalScrollBarVisibility="Auto">
                    <ItemsPresenter/>
                  </ScrollViewer>
                </Border>
              </Popup>
            </Grid>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>

    <!-- CheckBox -->
    <Style TargetType="CheckBox">
      <Setter Property="Foreground" Value="#CBD5E1"/>
      <Setter Property="FontSize" Value="12.5"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="CheckBox">
            <StackPanel Orientation="Horizontal" VerticalAlignment="Center">
              <Border x:Name="chkBox" Width="17" Height="17" CornerRadius="5"
                      Background="#0B0F17" BorderBrush="#334155" BorderThickness="1.3"
                      VerticalAlignment="Center" Margin="0,0,8,0">
                <Path x:Name="chkMark" Data="M 3.5 8.5 L 7 12 L 13 5" Stroke="White" StrokeThickness="2"
                      StrokeStartLineCap="Round" StrokeEndLineCap="Round" StrokeLineJoin="Round"
                      Visibility="Collapsed"/>
              </Border>
              <ContentPresenter VerticalAlignment="Center"/>
            </StackPanel>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True">
                <Setter TargetName="chkBox" Property="BorderBrush" Value="#60A5FA"/>
              </Trigger>
              <Trigger Property="IsChecked" Value="True">
                <Setter TargetName="chkBox" Property="Background" Value="#2563EB"/>
                <Setter TargetName="chkBox" Property="BorderBrush" Value="#3B82F6"/>
                <Setter TargetName="chkMark" Property="Visibility" Value="Visible"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>

    <!-- Buttons -->
    <Style x:Key="BtnBase" TargetType="Button">
      <Setter Property="Background" Value="#1A2232"/>
      <Setter Property="Foreground" Value="#E2E8F0"/>
      <Setter Property="BorderBrush" Value="#2E3B52"/>
      <Setter Property="BorderThickness" Value="1"/>
      <Setter Property="Padding" Value="13,7"/>
      <Setter Property="FontSize" Value="12.5"/>
      <Setter Property="FontWeight" Value="Medium"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Border x:Name="bd" Background="{TemplateBinding Background}"
                    BorderBrush="{TemplateBinding BorderBrush}"
                    BorderThickness="{TemplateBinding BorderThickness}"
                    CornerRadius="7" Padding="{TemplateBinding Padding}">
              <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True">
                <Setter TargetName="bd" Property="Background" Value="#253046"/>
                <Setter TargetName="bd" Property="BorderBrush" Value="#475569"/>
              </Trigger>
              <Trigger Property="IsPressed" Value="True">
                <Setter TargetName="bd" Property="Opacity" Value="0.88"/>
              </Trigger>
              <Trigger Property="IsEnabled" Value="False">
                <Setter Property="Opacity" Value="0.45"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>

    <Style x:Key="BtnPrimary" TargetType="Button" BasedOn="{StaticResource BtnBase}">
      <Setter Property="Background">
        <Setter.Value>
          <LinearGradientBrush StartPoint="0,0" EndPoint="1,1">
            <GradientStop Color="#22C55E" Offset="0"/>
            <GradientStop Color="#16A34A" Offset="1"/>
          </LinearGradientBrush>
        </Setter.Value>
      </Setter>
      <Setter Property="BorderBrush" Value="#4ADE80"/>
      <Setter Property="Foreground" Value="#FFFFFF"/>
      <Setter Property="FontWeight" Value="SemiBold"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Border x:Name="bd" Background="{TemplateBinding Background}"
                    BorderBrush="{TemplateBinding BorderBrush}" BorderThickness="0.8"
                    CornerRadius="8" Padding="{TemplateBinding Padding}">
              <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True">
                <Setter TargetName="bd" Property="Opacity" Value="0.93"/>
              </Trigger>
              <Trigger Property="IsPressed" Value="True">
                <Setter TargetName="bd" Property="Opacity" Value="0.82"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>

    <Style x:Key="BtnAccent" TargetType="Button" BasedOn="{StaticResource BtnBase}">
      <Setter Property="Background">
        <Setter.Value>
          <LinearGradientBrush StartPoint="0,0" EndPoint="1,1">
            <GradientStop Color="#2563EB" Offset="0"/>
            <GradientStop Color="#1D4ED8" Offset="1"/>
          </LinearGradientBrush>
        </Setter.Value>
      </Setter>
      <Setter Property="BorderBrush" Value="#60A5FA"/>
      <Setter Property="Foreground" Value="White"/>
      <Setter Property="FontWeight" Value="SemiBold"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Border x:Name="bd" Background="{TemplateBinding Background}"
                    BorderBrush="{TemplateBinding BorderBrush}" BorderThickness="0.8"
                    CornerRadius="7" Padding="{TemplateBinding Padding}">
              <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True">
                <Setter TargetName="bd" Property="Opacity" Value="0.92"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>

    <Style x:Key="BtnDanger" TargetType="Button" BasedOn="{StaticResource BtnBase}">
      <Setter Property="Background" Value="#261318"/>
      <Setter Property="BorderBrush" Value="#7F1D1D"/>
      <Setter Property="Foreground" Value="#FCA5A5"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Border x:Name="bd" Background="{TemplateBinding Background}"
                    BorderBrush="{TemplateBinding BorderBrush}" BorderThickness="1"
                    CornerRadius="7" Padding="{TemplateBinding Padding}">
              <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True">
                <Setter TargetName="bd" Property="Background" Value="#3F151D"/>
                <Setter TargetName="bd" Property="BorderBrush" Value="#EF4444"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>

    <Style x:Key="BtnChip" TargetType="Button" BasedOn="{StaticResource BtnBase}">
      <Setter Property="Padding" Value="9,3.5"/>
      <Setter Property="FontSize" Value="11"/>
      <Setter Property="Background" Value="#141C2B"/>
      <Setter Property="BorderBrush" Value="#283549"/>
    </Style>

    <Style x:Key="BtnNav" TargetType="Button">
      <Setter Property="Background" Value="Transparent"/>
      <Setter Property="Foreground" Value="#94A3B8"/>
      <Setter Property="Padding" Value="16,8"/>
      <Setter Property="FontSize" Value="12.5"/>
      <Setter Property="FontWeight" Value="SemiBold"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Border x:Name="navBd" Background="{TemplateBinding Background}" CornerRadius="8" Padding="{TemplateBinding Padding}">
              <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True">
                <Setter TargetName="navBd" Property="Background" Value="#1A2333"/>
                <Setter Property="Foreground" Value="#F1F5F9"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>

    <Style x:Key="BtnWinCtrl" TargetType="Button">
      <Setter Property="Background" Value="Transparent"/>
      <Setter Property="Foreground" Value="#94A3B8"/>
      <Setter Property="Width" Value="38"/>
      <Setter Property="Height" Value="30"/>
      <Setter Property="FontSize" Value="13"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Border x:Name="ctrlBd" Background="{TemplateBinding Background}" CornerRadius="6">
              <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True">
                <Setter TargetName="ctrlBd" Property="Background" Value="#1E293B"/>
                <Setter Property="Foreground" Value="#F8FAFC"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>

    <Style x:Key="BtnWinClose" TargetType="Button" BasedOn="{StaticResource BtnWinCtrl}">
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Border x:Name="ctrlBd" Background="Transparent" CornerRadius="6">
              <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True">
                <Setter TargetName="ctrlBd" Property="Background" Value="#DC2626"/>
                <Setter Property="Foreground" Value="White"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>

    <Style TargetType="ProgressBar">
      <Setter Property="Height" Value="7"/>
      <Setter Property="Background" Value="#172030"/>
      <Setter Property="Foreground" Value="#22C55E"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="ProgressBar">
            <Grid>
              <Border Background="{TemplateBinding Background}" CornerRadius="3.5"/>
              <Border x:Name="PART_Track" CornerRadius="3.5" ClipToBounds="True">
                <Border x:Name="PART_Indicator" HorizontalAlignment="Left" CornerRadius="3.5">
                  <Border.Background>
                    <LinearGradientBrush StartPoint="0,0" EndPoint="1,0">
                      <GradientStop Color="#3B82F6" Offset="0"/>
                      <GradientStop Color="#22C55E" Offset="1"/>
                    </LinearGradientBrush>
                  </Border.Background>
                </Border>
              </Border>
            </Grid>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>
  </Window.Resources>

  <!-- Outer Shadow Margin -->
  <Grid Margin="14">
    <Border CornerRadius="15" BorderBrush="#263244" BorderThickness="1">
      <Border.Background>
        <LinearGradientBrush StartPoint="0,0" EndPoint="0.4,1">
          <GradientStop Color="#0D1320" Offset="0"/>
          <GradientStop Color="#090D16" Offset="1"/>
        </LinearGradientBrush>
      </Border.Background>
      <Border.Effect>
        <DropShadowEffect BlurRadius="22" ShadowDepth="6" Opacity="0.6" Color="#000000"/>
      </Border.Effect>

      <Grid>
        <Grid.RowDefinitions>
          <RowDefinition Height="Auto"/>
          <RowDefinition Height="Auto"/>
          <RowDefinition Height="Auto"/>
          <RowDefinition Height="*"/>
          <RowDefinition Height="Auto"/>
        </Grid.RowDefinitions>

        <!-- Custom Draggable Titlebar -->
        <Border x:Name="TitleBar" Grid.Row="0" Background="#0F172A" CornerRadius="14,14,0,0"
                BorderBrush="#1E293B" BorderThickness="0,0,0,1" Padding="18,12">
          <Grid>
            <Grid.ColumnDefinitions>
              <ColumnDefinition Width="Auto"/>
              <ColumnDefinition Width="*"/>
              <ColumnDefinition Width="Auto"/>
            </Grid.ColumnDefinitions>

            <!-- Brand Mark -->
            <Border Grid.Column="0" Width="36" Height="36" CornerRadius="10" Margin="0,0,12,0">
              <Border.Background>
                <LinearGradientBrush StartPoint="0,0" EndPoint="1,1">
                  <GradientStop Color="#3B82F6" Offset="0"/>
                  <GradientStop Color="#10B981" Offset="1"/>
                </LinearGradientBrush>
              </Border.Background>
              <Path Data="M 12 4 L 12 9 M 12 19 L 12 24 M 6 10 C 6 8.3 7.3 7 9 7 L 15 7 C 16.7 7 18 8.3 18 10 L 18 15 C 18 17.8 15.8 20 13 20 L 11 20 C 8.2 20 6 17.8 6 15 Z"
                    Stroke="White" StrokeThickness="2" StrokeStartLineCap="Round" StrokeEndLineCap="Round"
                    HorizontalAlignment="Center" VerticalAlignment="Center" Width="22" Height="22" Stretch="Uniform"/>
            </Border>

            <StackPanel Grid.Column="1" VerticalAlignment="Center">
              <StackPanel Orientation="Horizontal" VerticalAlignment="Center">
                <TextBlock Text="OpenCode Custom Provider" FontSize="16" FontWeight="Bold" Foreground="#F8FAFC"/>
                <Border Background="#172554" BorderBrush="#2563EB" BorderThickness="1" CornerRadius="10" Padding="8,1.5" Margin="10,0,0,0" VerticalAlignment="Center">
                  <TextBlock x:Name="TxtPluginVerBadge" Text="v2.1.0" FontSize="11" FontWeight="SemiBold" Foreground="#93C5FD"/>
                </Border>
                <Border Background="#0C2920" BorderBrush="#16A34A" BorderThickness="1" CornerRadius="10" Padding="8,1.5" Margin="6,0,0,0" VerticalAlignment="Center">
                  <TextBlock Text="Rune · Contract 1.22" FontSize="10.5" FontWeight="SemiBold" Foreground="#86EFAC"/>
                </Border>
              </StackPanel>
              <TextBlock Text="Modern installer, gateway model sync &amp; universal config studio" FontSize="11.5" Foreground="#64748B" Margin="0,1,0,0"/>
            </StackPanel>

            <StackPanel Grid.Column="2" Orientation="Horizontal" VerticalAlignment="Center">
              <Button x:Name="BtnRefreshEnv" Style="{StaticResource BtnBase}" Content="Refresh" Padding="11,5" FontSize="11.5" Margin="0,0,8,0"/>
              <Button x:Name="BtnWinMin" Style="{StaticResource BtnWinCtrl}" Content="&#x2013;" ToolTip="Minimize"/>
              <Button x:Name="BtnWinClose" Style="{StaticResource BtnWinClose}" Content="&#x2715;" ToolTip="Close" Margin="2,0,0,0"/>
            </StackPanel>
          </Grid>
        </Border>

        <!-- 3 Live Environment Status Cards -->
        <Grid Grid.Row="1" Margin="18,14,18,10">
          <Grid.ColumnDefinitions>
            <ColumnDefinition Width="*"/>
            <ColumnDefinition Width="10"/>
            <ColumnDefinition Width="*"/>
            <ColumnDefinition Width="10"/>
            <ColumnDefinition Width="*"/>
          </Grid.ColumnDefinitions>

          <Border Grid.Column="0" Background="#111827" BorderBrush="#1F2B3E" BorderThickness="1" CornerRadius="10" Padding="12,10">
            <StackPanel>
              <StackPanel Orientation="Horizontal" VerticalAlignment="Center">
                <Ellipse x:Name="DotOpenCode" Width="8" Height="8" Fill="#3B82F6" Margin="0,0,7,0"/>
                <TextBlock Text="OPENCODE HOST" FontSize="10" FontWeight="Bold" Foreground="#64748B"/>
              </StackPanel>
              <TextBlock x:Name="TxtCardOpenCode" Text="Detecting..." FontSize="13.5" FontWeight="SemiBold" Foreground="#F1F5F9" Margin="0,4,0,0"/>
              <TextBlock x:Name="TxtCardOpenCodeSub" Text="Checking version..." FontSize="11" Foreground="#8B9BB4" Margin="0,1,0,0" TextTrimming="CharacterEllipsis"/>
            </StackPanel>
          </Border>

          <Border Grid.Column="2" Background="#111827" BorderBrush="#1F2B3E" BorderThickness="1" CornerRadius="10" Padding="12,10">
            <StackPanel>
              <StackPanel Orientation="Horizontal" VerticalAlignment="Center">
                <Ellipse x:Name="DotPlugin" Width="8" Height="8" Fill="#64748B" Margin="0,0,7,0"/>
                <TextBlock Text="PLUGIN STATUS" FontSize="10" FontWeight="Bold" Foreground="#64748B"/>
              </StackPanel>
              <TextBlock x:Name="TxtCardPlugin" Text="Not Installed" FontSize="13.5" FontWeight="SemiBold" Foreground="#F1F5F9" Margin="0,4,0,0"/>
              <TextBlock x:Name="TxtCardPluginSub" Text="Ready to install" FontSize="11" Foreground="#8B9BB4" Margin="0,1,0,0" TextTrimming="CharacterEllipsis"/>
            </StackPanel>
          </Border>

          <Border Grid.Column="4" Background="#111827" BorderBrush="#1F2B3E" BorderThickness="1" CornerRadius="10" Padding="12,10">
            <StackPanel>
              <StackPanel Orientation="Horizontal" VerticalAlignment="Center">
                <Ellipse x:Name="DotProcess" Width="8" Height="8" Fill="#64748B" Margin="0,0,7,0"/>
                <TextBlock Text="RUNTIME PROCESS" FontSize="10" FontWeight="Bold" Foreground="#64748B"/>
              </StackPanel>
              <TextBlock x:Name="TxtCardProcess" Text="Checking..." FontSize="13.5" FontWeight="SemiBold" Foreground="#F1F5F9" Margin="0,4,0,0"/>
              <TextBlock x:Name="TxtCardProcessSub" Text="opencode-desktop / cli" FontSize="11" Foreground="#8B9BB4" Margin="0,1,0,0"/>
            </StackPanel>
          </Border>
        </Grid>

        <!-- Segmented Pill Navigation + Compat Banner -->
        <Grid Grid.Row="2" Margin="18,0,18,12">
          <Grid.ColumnDefinitions>
            <ColumnDefinition Width="Auto"/>
            <ColumnDefinition Width="12"/>
            <ColumnDefinition Width="*"/>
          </Grid.ColumnDefinitions>

          <Border Grid.Column="0" Background="#0F172A" BorderBrush="#1F2B3E" BorderThickness="1" CornerRadius="10" Padding="4">
            <StackPanel Orientation="Horizontal">
              <Button x:Name="NavInstall" Style="{StaticResource BtnNav}" Content="1. Install Plugin"/>
              <Button x:Name="NavSetup" Style="{StaticResource BtnNav}" Content="2. Direct Setup" Margin="3,0,0,0"/>
              <Button x:Name="NavWhatsNew" Style="{StaticResource BtnNav}" Content="3. What's New" Margin="3,0,0,0"/>
            </StackPanel>
          </Border>

          <Border x:Name="CompatBanner" Grid.Column="2" Background="#0F1C2E" BorderBrush="#2563EB" BorderThickness="1" CornerRadius="10" Padding="12,7" VerticalAlignment="Stretch">
            <TextBlock x:Name="TxtCompatBanner" TextWrapping="Wrap" FontSize="11.5" Foreground="#BFDBFE" VerticalAlignment="Center" Text="Checking OpenCode compatibility..."/>
          </Border>
        </Grid>

        <!-- Main View Content -->
        <Grid Grid.Row="3" Margin="18,0,18,0">

          <!-- VIEW 1: INSTALL PLUGIN -->
          <ScrollViewer x:Name="PanelInstall" VerticalScrollBarVisibility="Auto" Visibility="Visible">
            <StackPanel Margin="0,0,4,12">
              <!-- Destination Card -->
              <Border Background="#111827" BorderBrush="#1F2B3E" BorderThickness="1" CornerRadius="12" Padding="16" Margin="0,0,0,12">
                <StackPanel>
                  <TextBlock Text="Install Location" FontSize="13.5" FontWeight="SemiBold" Foreground="#F1F5F9" Margin="0,0,0,8"/>
                  <Grid Margin="0,0,0,8">
                    <Grid.ColumnDefinitions>
                      <ColumnDefinition Width="*"/>
                      <ColumnDefinition Width="Auto"/>
                      <ColumnDefinition Width="Auto"/>
                    </Grid.ColumnDefinitions>
                    <TextBox x:Name="TxtConfigDir" Grid.Column="0" FontFamily="Consolas" Margin="0,0,8,0"/>
                    <Button x:Name="BtnBrowseConfig" Grid.Column="1" Style="{StaticResource BtnBase}" Content="Browse..." Margin="0,0,8,0"/>
                    <Button x:Name="BtnOpenPluginsFolder" Grid.Column="2" Style="{StaticResource BtnBase}" Content="Open Folder"/>
                  </Grid>
                  <Border Background="#090E18" BorderBrush="#1E293B" BorderThickness="1" CornerRadius="7" Padding="10,6" Margin="0,0,0,10">
                    <TextBlock x:Name="TxtPluginDestPreview" FontSize="11.5" Foreground="#93C5FD" FontFamily="Consolas" TextTrimming="CharacterEllipsis"/>
                  </Border>
                  <CheckBox x:Name="ChkAutoRestart" IsChecked="True"
                            Content="Automatically restart OpenCode Desktop if running so changes apply immediately"/>
                </StackPanel>
              </Border>

              <!-- Visual 3-Step Install Checklist + Progress -->
              <Border Background="#111827" BorderBrush="#1F2B3E" BorderThickness="1" CornerRadius="12" Padding="16" Margin="0,0,0,12">
                <StackPanel>
                  <Grid Margin="0,0,0,10">
                    <Grid.ColumnDefinitions>
                      <ColumnDefinition Width="*"/>
                      <ColumnDefinition Width="Auto"/>
                    </Grid.ColumnDefinitions>
                    <TextBlock Text="Installation Checklist" FontSize="13.5" FontWeight="SemiBold" Foreground="#F1F5F9"/>
                    <TextBlock x:Name="TxtProgressStep" Grid.Column="1" Text="Ready to install" FontSize="11.5" FontWeight="SemiBold" Foreground="#60A5FA"/>
                  </Grid>
                  <ProgressBar x:Name="InstallProgress" Minimum="0" Maximum="100" Value="0" Margin="0,0,0,14"/>

                  <Grid Margin="0,0,0,8">
                    <Grid.ColumnDefinitions>
                      <ColumnDefinition Width="26"/>
                      <ColumnDefinition Width="*"/>
                    </Grid.ColumnDefinitions>
                    <Border x:Name="Step1Badge" Width="20" Height="20" CornerRadius="10" Background="#1E293B" BorderBrush="#334155" BorderThickness="1" HorizontalAlignment="Left">
                      <TextBlock x:Name="Step1Icon" Text="1" FontSize="10.5" FontWeight="Bold" Foreground="#94A3B8" HorizontalAlignment="Center" VerticalAlignment="Center"/>
                    </Border>
                    <TextBlock x:Name="Step1Text" Grid.Column="1" Text="Copy zero-dependency plugin package (package.json · index.js · rpc.js · gui/)" FontSize="12.5" Foreground="#CBD5E1" VerticalAlignment="Center"/>
                  </Grid>

                  <Grid Margin="0,0,0,8">
                    <Grid.ColumnDefinitions>
                      <ColumnDefinition Width="26"/>
                      <ColumnDefinition Width="*"/>
                    </Grid.ColumnDefinitions>
                    <Border x:Name="Step2Badge" Width="20" Height="20" CornerRadius="10" Background="#1E293B" BorderBrush="#334155" BorderThickness="1" HorizontalAlignment="Left">
                      <TextBlock x:Name="Step2Icon" Text="2" FontSize="10.5" FontWeight="Bold" Foreground="#94A3B8" HorizontalAlignment="Center" VerticalAlignment="Center"/>
                    </Border>
                    <TextBlock x:Name="Step2Text" Grid.Column="1" Text="Remove legacy Electron gui-experimental.cjs bundle &amp; unblock Windows flags" FontSize="12.5" Foreground="#CBD5E1" VerticalAlignment="Center"/>
                  </Grid>

                  <Grid Margin="0,0,0,14">
                    <Grid.ColumnDefinitions>
                      <ColumnDefinition Width="26"/>
                      <ColumnDefinition Width="*"/>
                    </Grid.ColumnDefinitions>
                    <Border x:Name="Step3Badge" Width="20" Height="20" CornerRadius="10" Background="#1E293B" BorderBrush="#334155" BorderThickness="1" HorizontalAlignment="Left">
                      <TextBlock x:Name="Step3Icon" Text="3" FontSize="10.5" FontWeight="Bold" Foreground="#94A3B8" HorizontalAlignment="Center" VerticalAlignment="Center"/>
                    </Border>
                    <TextBlock x:Name="Step3Text" Grid.Column="1" Text="Restart OpenCode Desktop &amp; approve 'Custom Providers' (server-write)" FontSize="12.5" Foreground="#CBD5E1" VerticalAlignment="Center"/>
                  </Grid>

                  <WrapPanel>
                    <Button x:Name="BtnInstallPlugin" Style="{StaticResource BtnPrimary}" Content="Install / Update Plugin" Padding="24,10" FontSize="13.5" Margin="0,0,10,6"/>
                    <Button x:Name="BtnUninstallPlugin" Style="{StaticResource BtnDanger}" Content="Uninstall" Padding="16,10" Margin="0,0,10,6"/>
                    <Button x:Name="BtnJumpToDirectSetup" Style="{StaticResource BtnAccent}" Content="Direct Setup (All Versions) &#x2192;" Padding="16,10" Margin="0,0,0,6"/>
                  </WrapPanel>
                </StackPanel>
              </Border>

              <!-- Activity Log Card -->
              <Border Background="#111827" BorderBrush="#1F2B3E" BorderThickness="1" CornerRadius="12" Padding="14">
                <StackPanel>
                  <TextBlock Text="Activity Log" FontSize="12.5" FontWeight="SemiBold" Foreground="#94A3B8" Margin="0,0,0,7"/>
                  <TextBox x:Name="TxtInstallLog" IsReadOnly="True" TextWrapping="Wrap" AcceptsReturn="True"
                           Height="130" VerticalScrollBarVisibility="Auto" VerticalContentAlignment="Top"
                           Background="#06090F" BorderBrush="#1E293B" FontFamily="Consolas" FontSize="11.5" Foreground="#93C5FD" Padding="10,8"/>
                </StackPanel>
              </Border>
            </StackPanel>
          </ScrollViewer>

          <!-- VIEW 2: DIRECT PROVIDER SETUP -->
          <ScrollViewer x:Name="PanelSetup" VerticalScrollBarVisibility="Auto" Visibility="Collapsed">
            <StackPanel Margin="0,0,4,12">
              <!-- Format & Load -->
              <Border Background="#111827" BorderBrush="#1F2B3E" BorderThickness="1" CornerRadius="12" Padding="14" Margin="0,0,0,10">
                <Grid>
                  <Grid.ColumnDefinitions>
                    <ColumnDefinition Width="1.2*"/>
                    <ColumnDefinition Width="12"/>
                    <ColumnDefinition Width="1.1*"/>
                    <ColumnDefinition Width="Auto"/>
                  </Grid.ColumnDefinitions>
                  <StackPanel Grid.Column="0">
                    <TextBlock Text="Config Schema Format" FontSize="11.5" Foreground="#8B9BB4" Margin="0,0,0,4"/>
                    <ComboBox x:Name="CmbSchemaMode" SelectedIndex="0">
                      <ComboBoxItem Content="Auto-Detect (Recommended)"/>
                      <ComboBoxItem Content="OpenCode V2 (providers + package + settings)"/>
                      <ComboBoxItem Content="OpenCode Legacy V1 (provider + npm + options)"/>
                    </ComboBox>
                  </StackPanel>
                  <StackPanel Grid.Column="2">
                    <TextBlock Text="Existing Providers in Config" FontSize="11.5" Foreground="#8B9BB4" Margin="0,0,0,4"/>
                    <ComboBox x:Name="CmbExistingProviders"/>
                  </StackPanel>
                  <StackPanel Grid.Column="3" Orientation="Horizontal" VerticalAlignment="Bottom" Margin="8,0,0,0">
                    <Button x:Name="BtnLoadProvider" Style="{StaticResource BtnBase}" Content="Load" Margin="0,0,6,0" Padding="12,7"/>
                    <Button x:Name="BtnDeleteProvider" Style="{StaticResource BtnDanger}" Content="Delete" Padding="12,7"/>
                  </StackPanel>
                </Grid>
              </Border>

              <!-- Connection -->
              <Border Background="#111827" BorderBrush="#1F2B3E" BorderThickness="1" CornerRadius="12" Padding="14" Margin="0,0,0,10">
                <StackPanel>
                  <Grid Margin="0,0,0,8">
                    <Grid.ColumnDefinitions>
                      <ColumnDefinition Width="*"/>
                      <ColumnDefinition Width="12"/>
                      <ColumnDefinition Width="*"/>
                    </Grid.ColumnDefinitions>
                    <StackPanel Grid.Column="0">
                      <TextBlock Text="Display Name" FontSize="11.5" Foreground="#8B9BB4" Margin="0,0,0,4"/>
                      <TextBox x:Name="TxtProvName" Text="My Proxy"/>
                    </StackPanel>
                    <StackPanel Grid.Column="2">
                      <TextBlock Text="Provider ID (slug)" FontSize="11.5" Foreground="#8B9BB4" Margin="0,0,0,4"/>
                      <TextBox x:Name="TxtProvId" Text="my-proxy" FontFamily="Consolas"/>
                    </StackPanel>
                  </Grid>
                  <Grid Margin="0,0,0,8">
                    <Grid.ColumnDefinitions>
                      <ColumnDefinition Width="*"/>
                      <ColumnDefinition Width="12"/>
                      <ColumnDefinition Width="*"/>
                    </Grid.ColumnDefinitions>
                    <StackPanel Grid.Column="0">
                      <TextBlock Text="API Compatibility" FontSize="11.5" Foreground="#8B9BB4" Margin="0,0,0,4"/>
                      <ComboBox x:Name="CmbProtocol" SelectedIndex="0"/>
                    </StackPanel>
                    <StackPanel Grid.Column="2">
                      <TextBlock Text="Base URL (keep /v1 if used)" FontSize="11.5" Foreground="#8B9BB4" Margin="0,0,0,4"/>
                      <TextBox x:Name="TxtBaseUrl" Text="https://api.example.com/v1" FontFamily="Consolas"/>
                    </StackPanel>
                  </Grid>
                  <Grid>
                    <Grid.ColumnDefinitions>
                      <ColumnDefinition Width="*"/>
                      <ColumnDefinition Width="Auto"/>
                    </Grid.ColumnDefinitions>
                    <StackPanel Grid.Column="0">
                      <TextBlock x:Name="TxtApiKeyLabel" Text="API Key (or {env:MY_KEY})" FontSize="11.5" Foreground="#8B9BB4" Margin="0,0,0,4"/>
                      <PasswordBox x:Name="TxtApiKey"/>
                    </StackPanel>
                    <StackPanel Grid.Column="1" Orientation="Horizontal" VerticalAlignment="Bottom" Margin="8,0,0,0">
                      <Button x:Name="BtnFetchModels" Style="{StaticResource BtnAccent}" Content="Test &amp; Fetch Models" Padding="14,7.5"/>
                    </StackPanel>
                  </Grid>
                  <TextBlock x:Name="TxtFetchStatus" FontSize="11.5" Foreground="#8B9BB4" Margin="0,6,0,0" TextWrapping="Wrap"/>
                </StackPanel>
              </Border>

              <!-- Models & Limits -->
              <Border Background="#111827" BorderBrush="#1F2B3E" BorderThickness="1" CornerRadius="12" Padding="14" Margin="0,0,0,10">
                <StackPanel>
                  <Grid Margin="0,0,0,8">
                    <Grid.ColumnDefinitions>
                      <ColumnDefinition Width="*"/>
                      <ColumnDefinition Width="Auto"/>
                    </Grid.ColumnDefinitions>
                    <TextBlock x:Name="TxtModelsCount" Text="Models (0)" FontSize="13.5" FontWeight="SemiBold" Foreground="#F1F5F9" VerticalAlignment="Center"/>
                    <StackPanel Grid.Column="1" Orientation="Horizontal">
                      <TextBox x:Name="TxtManualModelId" Width="220" Margin="0,0,6,0" FontFamily="Consolas" ToolTip="Comma-separated model IDs"/>
                      <Button x:Name="BtnAddManualModel" Style="{StaticResource BtnBase}" Content="+ Add Model" Margin="0,0,6,0"/>
                      <Button x:Name="BtnRemoveSelectedModel" Style="{StaticResource BtnDanger}" Content="Remove"/>
                    </StackPanel>
                  </Grid>

                  <ListBox x:Name="LstModels" Height="120" Background="#070B12" BorderBrush="#1F2B3E" Foreground="#E2E8F0" FontFamily="Consolas" FontSize="12" Margin="0,0,0,10" Padding="4"/>

                  <Grid Margin="0,0,0,8">
                    <Grid.ColumnDefinitions>
                      <ColumnDefinition Width="*"/>
                      <ColumnDefinition Width="12"/>
                      <ColumnDefinition Width="*"/>
                    </Grid.ColumnDefinitions>
                    <StackPanel Grid.Column="0">
                      <TextBlock Text="Context Limit (e.g. 200000 or 1m)" FontSize="11.5" Foreground="#8B9BB4" Margin="0,0,0,4"/>
                      <TextBox x:Name="TxtCtxLim" Text="200000" FontFamily="Consolas"/>
                      <WrapPanel Margin="0,5,0,0">
                        <Button x:Name="BtnCtx128k" Style="{StaticResource BtnChip}" Content="128K" Margin="0,0,4,0"/>
                        <Button x:Name="BtnCtx200k" Style="{StaticResource BtnChip}" Content="200K" Margin="0,0,4,0"/>
                        <Button x:Name="BtnCtx400k" Style="{StaticResource BtnChip}" Content="400K" Margin="0,0,4,0"/>
                        <Button x:Name="BtnCtx1m" Style="{StaticResource BtnChip}" Content="1M" Margin="0,0,4,0"/>
                        <Button x:Name="BtnCtxAuto" Style="{StaticResource BtnChip}" Content="Auto"/>
                      </WrapPanel>
                    </StackPanel>
                    <StackPanel Grid.Column="2">
                      <TextBlock Text="Output Limit (e.g. 32000 or 64k)" FontSize="11.5" Foreground="#8B9BB4" Margin="0,0,0,4"/>
                      <TextBox x:Name="TxtOutLim" Text="" FontFamily="Consolas"/>
                      <WrapPanel Margin="0,5,0,0">
                        <Button x:Name="BtnOut16k" Style="{StaticResource BtnChip}" Content="16K" Margin="0,0,4,0"/>
                        <Button x:Name="BtnOut32k" Style="{StaticResource BtnChip}" Content="32K" Margin="0,0,4,0"/>
                        <Button x:Name="BtnOut64k" Style="{StaticResource BtnChip}" Content="64K" Margin="0,0,4,0"/>
                        <Button x:Name="BtnOut128k" Style="{StaticResource BtnChip}" Content="128K" Margin="0,0,4,0"/>
                        <Button x:Name="BtnOutAuto" Style="{StaticResource BtnChip}" Content="Auto"/>
                      </WrapPanel>
                    </StackPanel>
                  </Grid>

                  <TextBlock Text="Reasoning / Effort Variants (includes Xhigh, Max &amp; Ultra)" FontSize="11.5" Foreground="#8B9BB4" Margin="0,4,0,6"/>
                  <WrapPanel Margin="0,0,0,8">
                    <CheckBox x:Name="ChkEffLow" Content="low" IsChecked="True" Margin="0,0,14,4"/>
                    <CheckBox x:Name="ChkEffMed" Content="medium" IsChecked="True" Margin="0,0,14,4"/>
                    <CheckBox x:Name="ChkEffHigh" Content="high" IsChecked="True" Margin="0,0,14,4"/>
                    <CheckBox x:Name="ChkEffXhigh" Content="xhigh" IsChecked="True" Margin="0,0,14,4"/>
                    <CheckBox x:Name="ChkEffMax" Content="max" IsChecked="True" Margin="0,0,14,4"/>
                    <CheckBox x:Name="ChkEffUltra" Content="ultra" IsChecked="True" Margin="0,0,14,4"/>
                    <TextBlock Text="Ultra sends:" Foreground="#8B9BB4" FontSize="11.5" VerticalAlignment="Center" Margin="0,0,6,4"/>
                    <ComboBox x:Name="CmbUltraTarget" Width="92" SelectedIndex="0" Margin="0,0,8,4">
                      <ComboBoxItem Content="xhigh"/>
                      <ComboBoxItem Content="max"/>
                      <ComboBoxItem Content="ultra"/>
                    </ComboBox>
                  </WrapPanel>

                  <StackPanel Margin="0,0,0,10">
                    <TextBlock Text="Model API Compatibility Override" FontSize="11.5" Foreground="#8B9BB4" Margin="0,0,0,4"/>
                    <ComboBox x:Name="CmbModelProtocol" SelectedIndex="0"/>
                  </StackPanel>

                  <WrapPanel>
                    <Button x:Name="BtnApplySelectedModel" Style="{StaticResource BtnBase}" Content="Apply to Selected Model" Margin="0,0,8,0"/>
                    <Button x:Name="BtnApplyAllModels" Style="{StaticResource BtnAccent}" Content="Apply Limits &amp; Efforts to All Models"/>
                  </WrapPanel>
                </StackPanel>
              </Border>

              <!-- Save Footer -->
              <Border Background="#111827" BorderBrush="#1F2B3E" BorderThickness="1" CornerRadius="12" Padding="14">
                <Grid>
                  <Grid.ColumnDefinitions>
                    <ColumnDefinition Width="*"/>
                    <ColumnDefinition Width="Auto"/>
                  </Grid.ColumnDefinitions>
                  <StackPanel Grid.Column="0" VerticalAlignment="Center">
                    <CheckBox x:Name="ChkSetDefaultModel" Content="Set first model as default OpenCode model"/>
                    <TextBlock x:Name="TxtDirectSaveStatus" FontSize="11.5" Foreground="#4ADE80" Margin="0,5,0,0" TextWrapping="Wrap"/>
                  </StackPanel>
                  <Button x:Name="BtnSaveDirectProvider" Grid.Column="1" Style="{StaticResource BtnPrimary}" Content="Save Provider to Config" Padding="20,9"/>
                </Grid>
              </Border>
            </StackPanel>
          </ScrollViewer>

          <!-- VIEW 3: WHAT'S NEW -->
          <ScrollViewer x:Name="PanelWhatsNew" VerticalScrollBarVisibility="Auto" Visibility="Collapsed">
            <StackPanel Margin="0,0,4,12">
              <Border Background="#111827" BorderBrush="#1F2B3E" BorderThickness="1" CornerRadius="12" Padding="16" Margin="0,0,0,10">
                <StackPanel>
                  <TextBlock Text="What's New in Plugin v2.1.0" FontSize="15" FontWeight="Bold" Foreground="#F8FAFC" Margin="0,0,0,4"/>
                  <TextBlock Text="Built natively for OpenCode v2.6.6+ (Rune + Psychoscript + Server RPC, Contract 1.22)." FontSize="12.5" Foreground="#94A3B8"/>
                </StackPanel>
              </Border>

              <Border Background="#111827" BorderBrush="#1D4ED8" BorderThickness="1" CornerRadius="12" Padding="14" Margin="0,0,0,10">
                <StackPanel>
                  <TextBlock Text="NEW  ·  Gateway Model Sync &amp; Diff" FontSize="13" FontWeight="SemiBold" Foreground="#93C5FD" Margin="0,0,0,4"/>
                  <TextBlock TextWrapping="Wrap" FontSize="12.5" Foreground="#CBD5E1"
                             Text="Scan any custom provider (or all gateways at once) via Settings -> Custom Providers or /custom-provider-sync. Review newly added models (+), missing models (-), and changed context/output limits (~) before applying selectively."/>
                </StackPanel>
              </Border>

              <Border Background="#111827" BorderBrush="#1F2B3E" BorderThickness="1" CornerRadius="12" Padding="14" Margin="0,0,0,10">
                <StackPanel>
                  <TextBlock Text="Native OpenCode v2.6+ Architecture" FontSize="13" FontWeight="SemiBold" Foreground="#86EFAC" Margin="0,0,0,4"/>
                  <TextBlock TextWrapping="Wrap" FontSize="12.5" Foreground="#CBD5E1"
                             Text="Migrated completely from legacy Electron gui-experimental.cjs to Psychoscript (gui/plugin.toml + gui/init.js) with zero-dependency Server RPC (index.js + rpc.js). Works across Desktop, Web, and remote servers."/>
                </StackPanel>
              </Border>

              <Border Background="#111827" BorderBrush="#1F2B3E" BorderThickness="1" CornerRadius="12" Padding="14" Margin="0,0,0,10">
                <StackPanel>
                  <TextBlock Text="Gateway Model Discovery &amp; New Protocols" FontSize="13" FontWeight="SemiBold" Foreground="#E2E8F0" Margin="0,0,0,4"/>
                  <TextBlock TextWrapping="Wrap" FontSize="12.5" Foreground="#CBD5E1"
                             Text="Supports native OpenCode v2.6 discovery (openai, openrouter, litellm), anthropic-compatible, openai/chat, and openai/responses while preserving canonical, compatibility, body, identity, and timeout fields."/>
                </StackPanel>
              </Border>

              <Border Background="#0F1C2E" BorderBrush="#2563EB" BorderThickness="1" CornerRadius="12" Padding="14">
                <StackPanel>
                  <TextBlock Text="First-Launch Checklist" FontSize="13" FontWeight="SemiBold" Foreground="#BFDBFE" Margin="0,0,0,4"/>
                  <TextBlock TextWrapping="Wrap" FontSize="12.5" Foreground="#DBEAFE"
                             Text="1. Click 'Install / Update Plugin' on Tab 1.  2. Open OpenCode Desktop and click 'Enable' on the permission prompt (capability: server-write).  3. Go to Settings -> Custom Providers or type /custom-provider or /custom-provider-sync."/>
                </StackPanel>
              </Border>
            </StackPanel>
          </ScrollViewer>
        </Grid>

        <!-- Minimal Footer -->
        <Border Grid.Row="4" Background="#0A0F1A" CornerRadius="0,0,14,14" BorderBrush="#1E293B" BorderThickness="0,1,0,0" Padding="18,8">
          <Grid>
            <TextBlock x:Name="TxtSubHeader" Text="Initializing..." FontSize="11" Foreground="#64748B" VerticalAlignment="Center"/>
            <TextBlock Text="No Node.js or npm required  ·  Synchronized via opencode.jsonc" FontSize="11" Foreground="#475569" HorizontalAlignment="Right" VerticalAlignment="Center"/>
          </Grid>
        </Border>
      </Grid>
    </Border>
  </Grid>
</Window>
'@

$reader = New-Object System.Xml.XmlNodeReader $xaml
$window = [Windows.Markup.XamlReader]::Load($reader)

# Bind named controls
$controls = @{}
$nsMgr = New-Object System.Xml.XmlNamespaceManager($xaml.NameTable)
$nsMgr.AddNamespace("x", "http://schemas.microsoft.com/winfx/2006/xaml")
foreach ($node in $xaml.SelectNodes("//*[@x:Name]", $nsMgr)) {
  $name = $node.GetAttribute("Name", "http://schemas.microsoft.com/winfx/2006/xaml")
  $controls[$name] = $window.FindName($name)
}

# Window chrome interactions
$controls.TitleBar.Add_MouseLeftButtonDown({
  if ($_.ClickCount -eq 2) {
    $window.WindowState = if ($window.WindowState -eq "Maximized") { "Normal" } else { "Maximized" }
  } else {
    try { $window.DragMove() } catch { }
  }
})
$controls.BtnWinMin.Add_Click({ $window.WindowState = "Minimized" })
$controls.BtnWinClose.Add_Click({ $window.Close() })

# Segmented navigation
function Select-NavTab([string]$TabName) {
  $controls.PanelInstall.Visibility  = if ($TabName -eq "Install")  { "Visible" } else { "Collapsed" }
  $controls.PanelSetup.Visibility    = if ($TabName -eq "Setup")    { "Visible" } else { "Collapsed" }
  $controls.PanelWhatsNew.Visibility = if ($TabName -eq "WhatsNew") { "Visible" } else { "Collapsed" }

  foreach ($pair in @(
    @{ Btn = $controls.NavInstall;  Active = ($TabName -eq "Install") },
    @{ Btn = $controls.NavSetup;    Active = ($TabName -eq "Setup") },
    @{ Btn = $controls.NavWhatsNew; Active = ($TabName -eq "WhatsNew") }
  )) {
    if ($pair.Active) {
      Set-Brush $pair.Btn "Background" "#1D4ED8"
      Set-Brush $pair.Btn "Foreground" "#FFFFFF"
    } else {
      Set-Brush $pair.Btn "Background" "Transparent"
      Set-Brush $pair.Btn "Foreground" "#94A3B8"
    }
  }
}

$controls.NavInstall.Add_Click({ Select-NavTab "Install" })
$controls.NavSetup.Add_Click({ Select-NavTab "Setup" })
$controls.NavWhatsNew.Add_Click({ Select-NavTab "WhatsNew" })

# Step indicator helper
function Set-StepState([int]$StepNum, [string]$State) {
  $badge = $controls["Step${StepNum}Badge"]
  $icon  = $controls["Step${StepNum}Icon"]
  $text  = $controls["Step${StepNum}Text"]
  if ($State -eq "done") {
    Set-Brush $badge "Background" "#16A34A"
    Set-Brush $badge "BorderBrush" "#4ADE80"
    $icon.Text = [char]0x2713
    Set-Brush $icon "Foreground" "#FFFFFF"
    Set-Brush $text "Foreground" "#E2E8F0"
  } elseif ($State -eq "active") {
    Set-Brush $badge "Background" "#1D4ED8"
    Set-Brush $badge "BorderBrush" "#60A5FA"
    $icon.Text = [string]$StepNum
    Set-Brush $icon "Foreground" "#FFFFFF"
    Set-Brush $text "Foreground" "#F8FAFC"
  } else {
    Set-Brush $badge "Background" "#1E293B"
    Set-Brush $badge "BorderBrush" "#334155"
    $icon.Text = [string]$StepNum
    Set-Brush $icon "Foreground" "#94A3B8"
    Set-Brush $text "Foreground" "#CBD5E1"
  }
}

# Populate Protocols combos
[void]$controls.CmbModelProtocol.Items.Add("Inherit Provider Default")
foreach ($p in $ProtocolPresets) {
  [void]$controls.CmbProtocol.Items.Add($p.Label)
  [void]$controls.CmbModelProtocol.Items.Add($p.Label)
}
$controls.CmbProtocol.SelectedIndex = 0
$controls.CmbModelProtocol.SelectedIndex = 0

function Get-SelectedModelProtocolId {
  $idx = $controls.CmbModelProtocol.SelectedIndex
  if ($idx -ge 1 -and ($idx - 1) -lt $ProtocolPresets.Count) {
    return $ProtocolPresets[$idx - 1].Id
  }
  return "inherit"
}

# State
$script:ResolvedConfigDir = Resolve-OpenCodeConfigDir $ConfigDir
$controls.TxtConfigDir.Text = $script:ResolvedConfigDir
$script:DirectModels = New-Object System.Collections.ArrayList
$script:LoadedExistingMaskKey = ""
$script:IdEditedManually = $false
$script:SyncingModelFields = $false

function Append-Log([string]$Line) {
  $ts = (Get-Date).ToString("HH:mm:ss")
  $controls.TxtInstallLog.AppendText("[$ts] $Line`r`n")
  $controls.TxtInstallLog.ScrollToEnd()
}

function Refresh-DirectModelsList {
  $controls.LstModels.Items.Clear()
  foreach ($m in $script:DirectModels) {
    $ctxTxt = if ($m.contextLimit) { "ctx $($m.contextLimit)" } else { "ctx auto" }
    $outTxt = if ($m.outputLimit) { " | out $($m.outputLimit)" } else { "" }
    $effTxt = if ($m.effortLevels.Count -gt 0) { " | [" + ($m.effortLevels -join "/") + "]" } else { " | [auto]" }
    $protoTxt = if ($m.protocol -and $m.protocol -ne "inherit") { " | $($m.protocol)" } else { "" }
    [void]$controls.LstModels.Items.Add("$($m.id)  ($ctxTxt$outTxt$protoTxt$effTxt)")
  }
  $controls.TxtModelsCount.Text = "Models ($($script:DirectModels.Count))"
}

function Refresh-ExistingProvidersDropdown {
  $controls.CmbExistingProviders.Items.Clear()
  $cfgFile = Resolve-ConfigFilePath $controls.TxtConfigDir.Text.Trim()
  try {
    $cfg = Read-OpenCodeConfig $cfgFile
    $ids = New-Object System.Collections.Generic.List[string]
    if ($cfg.Contains("providers") -and $cfg.providers -is [System.Collections.IDictionary]) {
      foreach ($k in $cfg.providers.Keys) {
        $ent = $cfg.providers[$k]
        if (-not ($ent -is [System.Collections.IDictionary])) { continue }
        $hasPkg = ($ent.Contains("package") -and $ent["package"]) -or ($ent.Contains("npm") -and $ent["npm"])
        $hasUrl = $ent.Contains("settings") -and ($ent["settings"] -is [System.Collections.IDictionary]) -and $ent["settings"].Contains("baseURL") -and $ent["settings"]["baseURL"]
        if (($hasPkg -or $hasUrl) -and -not $ids.Contains($k)) { $ids.Add($k) }
      }
    }
    if ($cfg.Contains("provider") -and $cfg.provider -is [System.Collections.IDictionary]) {
      foreach ($k in $cfg.provider.Keys) { if (-not $ids.Contains($k)) { $ids.Add($k) } }
    }
    foreach ($id in $ids) { [void]$controls.CmbExistingProviders.Items.Add($id) }
    if ($ids.Count -gt 0) { $controls.CmbExistingProviders.SelectedIndex = 0 }
  } catch { }
}

function Refresh-Environment {
  $cfgDir = $controls.TxtConfigDir.Text.Trim()
  if (-not $cfgDir) { $cfgDir = Resolve-OpenCodeConfigDir "" }
  $targetDir = Join-Path (Join-Path $cfgDir "plugins") "custom-provider"
  $controls.TxtPluginDestPreview.Text = $targetDir

  $srcDir = Resolve-PluginSourceDir
  $pkgVer = "2.1.0"
  if ($srcDir -and (Test-Path -LiteralPath (Join-Path $srcDir "package.json"))) {
    try {
      $pkgVer = [string]((Get-Content -LiteralPath (Join-Path $srcDir "package.json") -Raw | ConvertFrom-Json).version)
    } catch { }
  }
  $controls.TxtPluginVerBadge.Text = "v$pkgVer"

  $desktopExe = Find-OpenCodeDesktopExe
  $verInfo = Get-OpenCodeVersionInfo $desktopExe
  $installedPkg = Join-Path $targetDir "package.json"
  $instVer = $null
  if (Test-Path -LiteralPath $installedPkg) {
    try { $instVer = [string]((Get-Content -LiteralPath $installedPkg -Raw | ConvertFrom-Json).version) } catch { }
  }
  $running = @(Get-Process -Name "opencode-desktop", "OpenCode", "opencode-cli" -ErrorAction SilentlyContinue).Count -gt 0

  # Update 3 live status cards
  if ($verInfo.RawVersion) {
    $controls.TxtCardOpenCode.Text = "v$($verInfo.RawVersion)"
    if ($verInfo.SupportsGuiPlugin) {
      Set-Brush $controls.DotOpenCode "Fill" "#22C55E"
      $controls.TxtCardOpenCodeSub.Text = "Rune · Psychoscript ready"
    } elseif ($verInfo.IsLegacyElectron) {
      Set-Brush $controls.DotOpenCode "Fill" "#F59E0B"
      $controls.TxtCardOpenCodeSub.Text = "Legacy Electron (update to 2.6+)"
    } else {
      Set-Brush $controls.DotOpenCode "Fill" "#F59E0B"
      $controls.TxtCardOpenCodeSub.Text = "Older version (use Direct Setup)"
    }
  } else {
    $controls.TxtCardOpenCode.Text = if ($desktopExe) { "Installed" } else { "Not Detected" }
    Set-Brush $controls.DotOpenCode "Fill" "#3B82F6"
    $controls.TxtCardOpenCodeSub.Text = if ($desktopExe) { "OpenCode Desktop found" } else { "Install target ready" }
  }

  if ($instVer) {
    $controls.TxtCardPlugin.Text = "v$instVer"
    if ($instVer -eq $pkgVer) {
      Set-Brush $controls.DotPlugin "Fill" "#22C55E"
      $controls.TxtCardPluginSub.Text = "Up to date"
      Set-StepState 1 "done"
      Set-StepState 2 "done"
    } else {
      Set-Brush $controls.DotPlugin "Fill" "#3B82F6"
      $controls.TxtCardPluginSub.Text = "Update available -> v$pkgVer"
      Set-StepState 1 "pending"
      Set-StepState 2 "pending"
    }
  } else {
    $controls.TxtCardPlugin.Text = "Not Installed"
    Set-Brush $controls.DotPlugin "Fill" "#64748B"
    $controls.TxtCardPluginSub.Text = "Click Install to deploy v$pkgVer"
    Set-StepState 1 "pending"
    Set-StepState 2 "pending"
  }

  if ($running) {
    $controls.TxtCardProcess.Text = "Running"
    Set-Brush $controls.DotProcess "Fill" "#22C55E"
    $controls.TxtCardProcessSub.Text = "Will restart if checked"
  } else {
    $controls.TxtCardProcess.Text = "Closed"
    Set-Brush $controls.DotProcess "Fill" "#64748B"
    $controls.TxtCardProcessSub.Text = "Launch after installing"
  }

  $ocText = if ($verInfo.RawVersion) { "OpenCode v$($verInfo.RawVersion)" } elseif ($desktopExe) { "OpenCode Desktop detected" } else { "OpenCode not auto-detected" }
  $instText = if ($instVer) { "Installed: v$instVer" } else { "Not installed yet" }
  $runText = if ($running) { "Running" } else { "Closed" }
  $controls.TxtSubHeader.Text = "$ocText  ·  $instText  ·  $runText"

  if ($verInfo.SupportsGuiPlugin -eq $true) {
    Set-Brush $controls.CompatBanner "Background" "#0B2418"
    Set-Brush $controls.CompatBanner "BorderBrush" "#16A34A"
    Set-Brush $controls.TxtCompatBanner "Foreground" "#BBF7D0"
    $controls.TxtCompatBanner.Text = "Ready for OpenCode v$($verInfo.RawVersion): Install on Tab 1, then approve 'Custom Providers' (server-write) on launch."
  } elseif ($verInfo.IsLegacyElectron) {
    Set-Brush $controls.CompatBanner "Background" "#261B09"
    Set-Brush $controls.CompatBanner "BorderBrush" "#D97706"
    Set-Brush $controls.TxtCompatBanner "Foreground" "#FDE68A"
    $controls.TxtCompatBanner.Text = "Legacy Electron (v$($verInfo.RawVersion)) detected. Update OpenCode to v2.6.0+ for the GUI plugin, or use Tab 2 (Direct Setup)."
  } elseif ($verInfo.SupportsGuiPlugin -eq $false) {
    Set-Brush $controls.CompatBanner "Background" "#261B09"
    Set-Brush $controls.CompatBanner "BorderBrush" "#D97706"
    Set-Brush $controls.TxtCompatBanner "Foreground" "#FDE68A"
    $controls.TxtCompatBanner.Text = "Older OpenCode (v$($verInfo.RawVersion)). Use Tab 2 (Direct Setup) for any v1.x/v2.x version, or update to v2.6+."
  } else {
    Set-Brush $controls.CompatBanner "Background" "#0F1C2E"
    Set-Brush $controls.CompatBanner "BorderBrush" "#2563EB"
    Set-Brush $controls.TxtCompatBanner "Foreground" "#BFDBFE"
    $controls.TxtCompatBanner.Text = "Tab 1 installs the OpenCode v2.6+ Psychoscript plugin. Tab 2 works directly with opencode.jsonc on ALL versions."
  }

  Refresh-ExistingProvidersDropdown
}

function Pump-UI {
  [System.Windows.Forms.Application]::DoEvents()
}

function Invoke-PluginInstallGui {
  $srcDir = Resolve-PluginSourceDir
  if (-not $srcDir) {
    [System.Windows.Forms.MessageBox]::Show("Could not find OpenCode v2.6+ plugin files (package.json, index.js, rpc.js, gui\plugin.toml, gui\init.js) next to installer. Extract the ZIP archive first.", "Missing Files", [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Error) | Out-Null
    return
  }

  $controls.BtnInstallPlugin.IsEnabled = $false
  try {
    $cfgDir = $controls.TxtConfigDir.Text.Trim()
    if (-not $cfgDir) { $cfgDir = Resolve-OpenCodeConfigDir "" }
    $targetDir = Join-Path (Join-Path $cfgDir "plugins") "custom-provider"
    New-Item -ItemType Directory -Path $targetDir -Force | Out-Null

    # Step 1: Copy files
    Set-StepState 1 "active"
    $controls.TxtProgressStep.Text = "Copying plugin files..."
    $controls.InstallProgress.Value = 20
    Pump-UI

    $reqFiles = @("package.json", "index.js", "rpc.js", "gui\plugin.toml", "gui\init.js")
    $optFiles = @("gui\icons\providers.svg")
    $allFiles = @($reqFiles)
    foreach ($rel in $optFiles) {
      if (Test-Path -LiteralPath (Join-Path $srcDir $rel)) { $allFiles += $rel }
    }

    $copied = 0
    foreach ($rel in $allFiles) {
      $s = Join-Path $srcDir $rel
      $d = Join-Path $targetDir $rel
      $parent = Split-Path -Parent $d
      if (-not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
      Copy-Item -LiteralPath $s -Destination $d -Force
      if ((Get-Item -LiteralPath $d).Length -ne (Get-Item -LiteralPath $s).Length) {
        throw "Verification mismatch copying $rel"
      }
      $copied++
      $controls.InstallProgress.Value = 20 + [int](($copied / $allFiles.Count) * 40)
      Pump-UI
    }
    Set-StepState 1 "done"
    Append-Log "Copied $($allFiles.Count) files to: $targetDir"

    # Step 2: Clean legacy + unblock
    Set-StepState 2 "active"
    $controls.TxtProgressStep.Text = "Cleaning legacy files & unblocking..."
    $controls.InstallProgress.Value = 70
    Pump-UI

    $staleLegacy = Join-Path $targetDir "gui-experimental.cjs"
    if (Test-Path -LiteralPath $staleLegacy) {
      Remove-Item -LiteralPath $staleLegacy -Force -ErrorAction SilentlyContinue
      Append-Log "Removed legacy Electron bundle: gui-experimental.cjs"
    }
    foreach ($rel in $allFiles) {
      try { Unblock-File -LiteralPath (Join-Path $targetDir $rel) -ErrorAction SilentlyContinue } catch { }
    }
    Set-StepState 2 "done"
    $controls.InstallProgress.Value = 82
    Pump-UI

    # Step 3: Restart if requested
    Set-StepState 3 "active"
    $running = Get-Process -Name "opencode-desktop", "OpenCode", "opencode-cli" -ErrorAction SilentlyContinue
    $desktopExe = Find-OpenCodeDesktopExe
    if ($running -and $controls.ChkAutoRestart.IsChecked) {
      $controls.TxtProgressStep.Text = "Restarting OpenCode Desktop..."
      Pump-UI
      Append-Log "Stopping running OpenCode processes..."
      $running | Stop-Process -Force -ErrorAction SilentlyContinue
      Start-Sleep -Milliseconds 1200
      if ($desktopExe -and (Test-Path -LiteralPath $desktopExe)) {
        Start-Process -FilePath $desktopExe | Out-Null
        Append-Log "Restarted OpenCode Desktop ($desktopExe)."
      } else {
        Append-Log "Stopped OpenCode processes. Launch OpenCode to activate."
      }
    } elseif ($running) {
      Append-Log "NOTE: Quit OpenCode Desktop completely from System Tray and reopen it."
    } else {
      Append-Log "Launch OpenCode Desktop to activate the plugin."
    }

    Set-StepState 3 "done"
    $controls.InstallProgress.Value = 100
    $controls.TxtProgressStep.Text = "Installed! Approve prompt in OpenCode"
    Append-Log "DONE: Approve 'Enable plugin Custom Providers?' (server-write), then open Settings -> Custom Providers."
    Refresh-Environment
    Set-StepState 1 "done"
    Set-StepState 2 "done"
    Set-StepState 3 "done"
  } finally {
    $controls.BtnInstallPlugin.IsEnabled = $true
  }
}

function Invoke-PluginUninstallGui {
  $cfgDir = $controls.TxtConfigDir.Text.Trim()
  if (-not $cfgDir) { $cfgDir = Resolve-OpenCodeConfigDir "" }
  $targetDir = Join-Path (Join-Path $cfgDir "plugins") "custom-provider"
  if (Test-Path -LiteralPath $targetDir) {
    Remove-Item -LiteralPath $targetDir -Recurse -Force
    Append-Log "Removed plugin directory: $targetDir"
  } else {
    Append-Log "Plugin is not installed at: $targetDir"
  }
  $controls.InstallProgress.Value = 0
  $controls.TxtProgressStep.Text = "Uninstalled"
  Set-StepState 1 "pending"
  Set-StepState 2 "pending"
  Set-StepState 3 "pending"
  Refresh-Environment
}

function Get-CheckedEffortsFromUI {
  $list = New-Object System.Collections.Generic.List[string]
  if ($controls.ChkEffLow.IsChecked) { $list.Add("low") }
  if ($controls.ChkEffMed.IsChecked) { $list.Add("medium") }
  if ($controls.ChkEffHigh.IsChecked) { $list.Add("high") }
  if ($controls.ChkEffXhigh.IsChecked) { $list.Add("xhigh") }
  if ($controls.ChkEffMax.IsChecked) { $list.Add("max") }
  if ($controls.ChkEffUltra.IsChecked) { $list.Add("ultra") }
  return ,([string[]]$list.ToArray())
}

function Get-UltraTargetFromUI {
  $sel = $controls.CmbUltraTarget.SelectedItem
  if ($sel -and $sel.Content) { return ([string]$sel.Content).Trim().ToLowerInvariant() }
  return "xhigh"
}

# Wire Events
$controls.BtnRefreshEnv.Add_Click({ Refresh-Environment })
$controls.BtnJumpToDirectSetup.Add_Click({ Select-NavTab "Setup" })

$controls.BtnBrowseConfig.Add_Click({
  $dlg = New-Object System.Windows.Forms.FolderBrowserDialog
  $dlg.Description = "Select OpenCode Configuration Folder (default: ~/.config/opencode)"
  if (Test-Path -LiteralPath $controls.TxtConfigDir.Text) { $dlg.SelectedPath = $controls.TxtConfigDir.Text }
  if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
    $controls.TxtConfigDir.Text = $dlg.SelectedPath
    Refresh-Environment
  }
})

$controls.BtnOpenPluginsFolder.Add_Click({
  $pDir = Join-Path $controls.TxtConfigDir.Text.Trim() "plugins"
  if (-not (Test-Path -LiteralPath $pDir)) { New-Item -ItemType Directory -Path $pDir -Force | Out-Null }
  Start-Process "explorer.exe" $pDir
})

$controls.BtnInstallPlugin.Add_Click({
  try {
    Invoke-PluginInstallGui
  } catch {
    $controls.TxtProgressStep.Text = "Install failed"
    Append-Log "ERROR: $($_.Exception.Message)"
    [System.Windows.Forms.MessageBox]::Show($_.Exception.Message, "Install Error", [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Error) | Out-Null
  }
})

$controls.BtnUninstallPlugin.Add_Click({
  try {
    Invoke-PluginUninstallGui
  } catch {
    Append-Log "ERROR: $($_.Exception.Message)"
  }
})

$controls.TxtProvName.Add_TextChanged({
  if (-not $script:IdEditedManually) {
    $slug = Slugify-ProviderId $controls.TxtProvName.Text
    if ($slug) { $controls.TxtProvId.Text = $slug }
  }
})
$controls.TxtProvId.Add_GotFocus({ $script:IdEditedManually = $true })

# Preset token buttons
$controls.BtnCtx128k.Add_Click({ $controls.TxtCtxLim.Text = "128000" })
$controls.BtnCtx200k.Add_Click({ $controls.TxtCtxLim.Text = "200000" })
$controls.BtnCtx400k.Add_Click({ $controls.TxtCtxLim.Text = "400000" })
$controls.BtnCtx1m.Add_Click({ $controls.TxtCtxLim.Text = "1000000" })
$controls.BtnCtxAuto.Add_Click({ $controls.TxtCtxLim.Text = "" })
$controls.BtnOut16k.Add_Click({ $controls.TxtOutLim.Text = "16000" })
$controls.BtnOut32k.Add_Click({ $controls.TxtOutLim.Text = "32000" })
$controls.BtnOut64k.Add_Click({ $controls.TxtOutLim.Text = "64000" })
$controls.BtnOut128k.Add_Click({ $controls.TxtOutLim.Text = "128000" })
$controls.BtnOutAuto.Add_Click({ $controls.TxtOutLim.Text = "" })

$controls.BtnAddManualModel.Add_Click({
  $raw = $controls.TxtManualModelId.Text.Trim()
  if (-not $raw) { return }
  $ctx = Parse-TokenInput $controls.TxtCtxLim.Text
  $out = Parse-TokenInput $controls.TxtOutLim.Text
  $effs = [string[]](Get-CheckedEffortsFromUI)
  $uTarget = Get-UltraTargetFromUI
  $mProto = Get-SelectedModelProtocolId
  foreach ($part in ($raw -split ',')) {
    $mid = $part.Trim()
    if (-not $mid) { continue }
    $exists = $false
    foreach ($m in $script:DirectModels) { if ($m.id -eq $mid) { $exists = $true; break } }
    if ($exists) { continue }
    [void]$script:DirectModels.Add([pscustomobject]@{
      id           = $mid
      name         = $mid
      protocol     = $mProto
      contextLimit = $ctx
      outputLimit  = $out
      effortLevels = $effs
      ultraTarget  = $uTarget
    })
  }
  $controls.TxtManualModelId.Text = ""
  Refresh-DirectModelsList
})

$controls.BtnRemoveSelectedModel.Add_Click({
  $idx = $controls.LstModels.SelectedIndex
  if ($idx -ge 0 -and $idx -lt $script:DirectModels.Count) {
    $script:DirectModels.RemoveAt($idx)
    Refresh-DirectModelsList
  }
})

function Sync-SelectedModelFromUI([switch]$IncludeLimits) {
  if ($script:SyncingModelFields) { return }
  $idx = $controls.LstModels.SelectedIndex
  if ($idx -lt 0 -or $idx -ge $script:DirectModels.Count) { return }
  $script:SyncingModelFields = $true
  try {
    $m = $script:DirectModels[$idx]
    if ($IncludeLimits) {
      $m.contextLimit = Parse-TokenInput $controls.TxtCtxLim.Text
      $m.outputLimit = Parse-TokenInput $controls.TxtOutLim.Text
    }
    $m.effortLevels = [string[]](Get-CheckedEffortsFromUI)
    $m.ultraTarget = Get-UltraTargetFromUI
    $m.protocol = Get-SelectedModelProtocolId
    Refresh-DirectModelsList
    if ($idx -lt $controls.LstModels.Items.Count) {
      $controls.LstModels.SelectedIndex = $idx
    }
  } finally {
    $script:SyncingModelFields = $false
  }
}

$controls.LstModels.Add_SelectionChanged({
  if ($script:SyncingModelFields) { return }
  $idx = $controls.LstModels.SelectedIndex
  if ($idx -ge 0 -and $idx -lt $script:DirectModels.Count) {
    $script:SyncingModelFields = $true
    try {
      $m = $script:DirectModels[$idx]
      $controls.TxtCtxLim.Text = if ($m.contextLimit) { [string]$m.contextLimit } else { "" }
      $controls.TxtOutLim.Text = if ($m.outputLimit) { [string]$m.outputLimit } else { "" }
      $controls.ChkEffLow.IsChecked = ($m.effortLevels -contains "low")
      $controls.ChkEffMed.IsChecked = ($m.effortLevels -contains "medium")
      $controls.ChkEffHigh.IsChecked = ($m.effortLevels -contains "high")
      $controls.ChkEffXhigh.IsChecked = ($m.effortLevels -contains "xhigh")
      $controls.ChkEffMax.IsChecked = ($m.effortLevels -contains "max")
      $controls.ChkEffUltra.IsChecked = ($m.effortLevels -contains "ultra")
      if ($m.ultraTarget) {
        for ($i = 0; $i -lt $controls.CmbUltraTarget.Items.Count; $i++) {
          if ([string]$controls.CmbUltraTarget.Items[$i].Content -eq $m.ultraTarget) {
            $controls.CmbUltraTarget.SelectedIndex = $i; break
          }
        }
      }
      $selProtoIdx = 0
      if ($m.protocol -and $m.protocol -ne "inherit") {
        for ($i = 0; $i -lt $ProtocolPresets.Count; $i++) {
          if ($ProtocolPresets[$i].Id -eq $m.protocol) { $selProtoIdx = $i + 1; break }
        }
      }
      $controls.CmbModelProtocol.SelectedIndex = $selProtoIdx
    } finally {
      $script:SyncingModelFields = $false
    }
  }
})

foreach ($chk in @($controls.ChkEffLow, $controls.ChkEffMed, $controls.ChkEffHigh, $controls.ChkEffXhigh, $controls.ChkEffMax, $controls.ChkEffUltra)) {
  $chk.Add_Checked({ Sync-SelectedModelFromUI })
  $chk.Add_Unchecked({ Sync-SelectedModelFromUI })
}
$controls.CmbUltraTarget.Add_SelectionChanged({ Sync-SelectedModelFromUI })
$controls.CmbModelProtocol.Add_SelectionChanged({ Sync-SelectedModelFromUI })

$controls.BtnApplySelectedModel.Add_Click({
  $idx = $controls.LstModels.SelectedIndex
  if ($idx -lt 0 -or $idx -ge $script:DirectModels.Count) { return }
  $m = $script:DirectModels[$idx]
  $m.contextLimit = Parse-TokenInput $controls.TxtCtxLim.Text
  $m.outputLimit = Parse-TokenInput $controls.TxtOutLim.Text
  $m.effortLevels = [string[]](Get-CheckedEffortsFromUI)
  $m.ultraTarget = Get-UltraTargetFromUI
  $m.protocol = Get-SelectedModelProtocolId
  Refresh-DirectModelsList
  $controls.LstModels.SelectedIndex = $idx
})

$controls.BtnApplyAllModels.Add_Click({
  $ctx = Parse-TokenInput $controls.TxtCtxLim.Text
  $out = Parse-TokenInput $controls.TxtOutLim.Text
  $effs = [string[]](Get-CheckedEffortsFromUI)
  $uTarget = Get-UltraTargetFromUI
  foreach ($m in $script:DirectModels) {
    $m.contextLimit = $ctx
    $m.outputLimit = $out
    $m.effortLevels = $effs
    $m.ultraTarget = $uTarget
  }
  Refresh-DirectModelsList
})

$controls.BtnFetchModels.Add_Click({
  $rawUrl = Normalize-BaseUrl $controls.TxtBaseUrl.Text
  if (-not ($rawUrl -match '^https?://')) {
    Set-Brush $controls.TxtFetchStatus "Foreground" "#FCA5A5"
    $controls.TxtFetchStatus.Text = "Enter a valid Base URL starting with http:// or https://"
    return
  }
  $controls.TxtBaseUrl.Text = $rawUrl
  $candidates = New-Object System.Collections.Generic.List[string]
  $candidates.Add("$rawUrl/models")
  try {
    $uri = [Uri]$rawUrl
    if ($uri.AbsolutePath.TrimEnd('/') -notmatch '/v\d+(?:alpha|beta)?$') {
      $candidates.Add("$rawUrl/v1/models")
    }
    if ($uri.AbsolutePath -and $uri.AbsolutePath -ne "/" -and -not $uri.AbsolutePath.TrimEnd('/').EndsWith("/v1")) {
      $candidates.Add("$($uri.Scheme)://$($uri.Authority)/v1/models")
    }
  } catch { }

  $keyVal = $controls.TxtApiKey.Password.Trim()
  if (-not $keyVal -and $script:LoadedExistingMaskKey) { $keyVal = $script:LoadedExistingMaskKey }
  $headers = @{ Accept = "application/json" }
  if ($keyVal) {
    $headers["Authorization"] = "Bearer $keyVal"
    $selPreset = $ProtocolPresets[$controls.CmbProtocol.SelectedIndex]
    if ($selPreset -and ($selPreset.Id -eq "anthropic" -or $selPreset.Id -eq "anthropic-compatible")) {
      $headers["x-api-key"] = $keyVal
      $headers["anthropic-version"] = "2023-06-01"
    }
  }

  Set-Brush $controls.TxtFetchStatus "Foreground" "#93C5FD"
  $controls.TxtFetchStatus.Text = "Probing models endpoint..."
  $window.Cursor = [System.Windows.Input.Cursors]::Wait
  Pump-UI

  $lastErr = "Request failed"
  $found = $false
  try {
    foreach ($probeUrl in ($candidates | Select-Object -Unique)) {
      try {
        $resp = Invoke-WebRequest -Uri $probeUrl -Method GET -Headers $headers -TimeoutSec 10 -UseBasicParsing
        $body = [string]$resp.Content
        if (-not $body.Trim()) { $lastErr = "Empty response ($($resp.StatusCode))"; continue }
        if ($body -match '^\s*(?:<!doctype|<html\b)') {
          $lastErr = "Endpoint returned HTML webpage instead of JSON (missing /v1?)."
          continue
        }
        $json = $body | ConvertFrom-Json
        $arr = if ($json.data) { $json.data } elseif ($json.models) { $json.models } elseif ($json -is [System.Collections.IEnumerable]) { $json } else { @() }
        $ctxDefault = Parse-TokenInput $controls.TxtCtxLim.Text
        $outDefault = Parse-TokenInput $controls.TxtOutLim.Text
        $effDefault = [string[]](Get-CheckedEffortsFromUI)
        $uDefault = Get-UltraTargetFromUI

        $added = 0
        foreach ($item in $arr) {
          $mid = if ($item.id) { [string]$item.id } elseif ($item.name) { [string]$item.name } else { "" }
          if (-not $mid) { continue }
          $exists = $false
          foreach ($existingM in $script:DirectModels) { if ($existingM.id -eq $mid) { $exists = $true; break } }
          if ($exists) { continue }
          $mCtx = if ($item.context_length) { [int]$item.context_length } elseif ($item.max_model_len) { [int]$item.max_model_len } elseif ($item.inputTokenLimit) { [int]$item.inputTokenLimit } else { $ctxDefault }
          $mOut = if ($item.max_output_tokens) { [int]$item.max_output_tokens } elseif ($item.outputTokenLimit) { [int]$item.outputTokenLimit } else { $outDefault }
          [void]$script:DirectModels.Add([pscustomobject]@{
            id           = $mid
            name         = if ($item.display_name) { [string]$item.display_name } elseif ($item.name) { [string]$item.name } else { $mid }
            protocol     = "inherit"
            contextLimit = $mCtx
            outputLimit  = $mOut
            effortLevels = $effDefault
            ultraTarget  = $uDefault
          })
          $added++
        }
        $suggestedBase = $probeUrl -replace '/models(?:\?.*)?$', ''
        if ($suggestedBase -and $suggestedBase -ne $controls.TxtBaseUrl.Text.Trim()) {
          $controls.TxtBaseUrl.Text = $suggestedBase
        }
        Refresh-DirectModelsList
        Set-Brush $controls.TxtFetchStatus "Foreground" "#4ADE80"
        $controls.TxtFetchStatus.Text = "Connected to $probeUrl - added $added model(s)."
        $found = $true
        break
      } catch {
        $lastErr = $_.Exception.Message
      }
    }
    if (-not $found) {
      Set-Brush $controls.TxtFetchStatus "Foreground" "#FCA5A5"
      $controls.TxtFetchStatus.Text = "Fetch failed: $lastErr"
    }
  } finally {
    $window.Cursor = [System.Windows.Input.Cursors]::Arrow
  }
})

$controls.BtnLoadProvider.Add_Click({
  $selId = [string]$controls.CmbExistingProviders.SelectedItem
  if (-not $selId) { return }
  $cfgFile = Resolve-ConfigFilePath $controls.TxtConfigDir.Text.Trim()
  try {
    $cfg = Read-OpenCodeConfig $cfgFile
    $raw = $null
    if ($cfg.Contains("providers") -and $cfg.providers -is [System.Collections.IDictionary] -and $cfg.providers.Contains($selId)) {
      $raw = $cfg.providers[$selId]
    } elseif ($cfg.Contains("provider") -and $cfg.provider -is [System.Collections.IDictionary] -and $cfg.provider.Contains($selId)) {
      $raw = $cfg.provider[$selId]
    }
    if (-not $raw) { return }
    $controls.TxtProvId.Text = $selId
    $script:IdEditedManually = $true
    $controls.TxtProvName.Text = if ($raw.Contains("name")) { [string]$raw["name"] } else { $selId }

    $pkg = if ($raw.Contains("package")) { [string]$raw["package"] } elseif ($raw.Contains("npm")) { [string]$raw["npm"] } else { "" }
    $pIdx = 0
    for ($i = 0; $i -lt $ProtocolPresets.Count; $i++) {
      if ($ProtocolPresets[$i].PkgV2 -eq $pkg -or $ProtocolPresets[$i].PkgV1 -eq $pkg) { $pIdx = $i; break }
    }
    $controls.CmbProtocol.SelectedIndex = $pIdx

    $sett = if ($raw.Contains("settings")) { $raw["settings"] } elseif ($raw.Contains("options")) { $raw["options"] } else { $null }
    if ($sett -is [System.Collections.IDictionary]) {
      $controls.TxtBaseUrl.Text = if ($sett.Contains("baseURL")) { [string]$sett["baseURL"] } else { "" }
      if ($sett.Contains("apiKey")) {
        $script:LoadedExistingMaskKey = [string]$sett["apiKey"]
        $controls.TxtApiKey.Password = ""
        $controls.TxtApiKeyLabel.Text = "API Key (leave blank to keep existing saved key)"
      }
    }

    $script:DirectModels.Clear()
    if ($raw.Contains("models") -and $raw["models"] -is [System.Collections.IDictionary]) {
      foreach ($mid in $raw["models"].Keys) {
        $mRaw = $raw["models"][$mid]
        if (-not ($mRaw -is [System.Collections.IDictionary])) { continue }
        $mCtx = if ($mRaw.Contains("limit") -and ($mRaw["limit"] -is [System.Collections.IDictionary]) -and $mRaw["limit"].Contains("context")) { [int]$mRaw["limit"]["context"] } else { $null }
        $mOut = if ($mRaw.Contains("limit") -and ($mRaw["limit"] -is [System.Collections.IDictionary]) -and $mRaw["limit"].Contains("output")) { [int]$mRaw["limit"]["output"] } else { $null }
        $effList = New-Object System.Collections.Generic.List[string]
        $uTgt = "xhigh"
        if ($mRaw.Contains("capabilities") -and ($mRaw["capabilities"] -is [System.Collections.IDictionary]) -and $mRaw["capabilities"].Contains("reasoning") -and ($mRaw["capabilities"]["reasoning"] -is [System.Collections.IDictionary]) -and $mRaw["capabilities"]["reasoning"].Contains("effort")) {
          foreach ($e in @($mRaw["capabilities"]["reasoning"]["effort"])) { if ($e -and -not $effList.Contains([string]$e)) { $effList.Add([string]$e) } }
        }
        if ($mRaw.Contains("variants") -and $null -ne $mRaw["variants"]) {
          if ($mRaw["variants"] -is [System.Collections.IDictionary]) {
            foreach ($vk in $mRaw["variants"].Keys) {
              if (-not $effList.Contains([string]$vk)) { $effList.Add([string]$vk) }
              $vEntry = $mRaw["variants"][$vk]
              if ($vk -eq "ultra" -and ($vEntry -is [System.Collections.IDictionary]) -and $vEntry.Contains("reasoningEffort")) { $uTgt = [string]$vEntry["reasoningEffort"] }
            }
          } elseif ($mRaw["variants"] -is [System.Collections.IEnumerable]) {
            foreach ($vItem in @($mRaw["variants"])) {
              if (($vItem -is [System.Collections.IDictionary]) -and $vItem.Contains("id")) {
                $vk = [string]$vItem["id"]
                if (-not $effList.Contains($vk)) { $effList.Add($vk) }
                if ($vk -eq "ultra" -and $vItem.Contains("settings") -and ($vItem["settings"] -is [System.Collections.IDictionary]) -and $vItem["settings"].Contains("reasoningEffort")) {
                  $uTgt = [string]$vItem["settings"]["reasoningEffort"]
                }
              }
            }
          }
        }
        $mPkg = if ($mRaw.Contains("package")) { [string]$mRaw["package"] } elseif ($mRaw.Contains("npm")) { [string]$mRaw["npm"] } else { "" }
        $mProto = "inherit"
        if ($mPkg) {
          foreach ($pr in $ProtocolPresets) {
            if ($pr.PkgV2 -eq $mPkg -or $pr.PkgV1 -eq $mPkg) { $mProto = $pr.Id; break }
          }
        }
        [void]$script:DirectModels.Add([pscustomobject]@{
          id           = $mid
          name         = if ($mRaw.Contains("name")) { [string]$mRaw["name"] } else { $mid }
          protocol     = $mProto
          contextLimit = $mCtx
          outputLimit  = $mOut
          effortLevels = [string[]]$effList.ToArray()
          ultraTarget  = $uTgt
        })
      }
    }
    Refresh-DirectModelsList
    if ($controls.LstModels.Items.Count -gt 0) {
      $controls.LstModels.SelectedIndex = 0
    }
    Set-Brush $controls.TxtDirectSaveStatus "Foreground" "#93C5FD"
    $controls.TxtDirectSaveStatus.Text = "Loaded '$selId'."
  } catch {
    Set-Brush $controls.TxtDirectSaveStatus "Foreground" "#FCA5A5"
    $controls.TxtDirectSaveStatus.Text = "Load failed: $($_.Exception.Message)"
  }
})

$controls.BtnDeleteProvider.Add_Click({
  $selId = [string]$controls.CmbExistingProviders.SelectedItem
  if (-not $selId) { return }
  $cfgFile = Resolve-ConfigFilePath $controls.TxtConfigDir.Text.Trim()
  try {
    $cfg = Read-OpenCodeConfig $cfgFile
    $changed = $false
    if ($cfg.Contains("providers") -and $cfg.providers -is [System.Collections.IDictionary] -and $cfg.providers.Contains($selId)) {
      $cfg.providers.Remove($selId); $changed = $true
    }
    if ($cfg.Contains("provider") -and $cfg.provider -is [System.Collections.IDictionary] -and $cfg.provider.Contains($selId)) {
      $cfg.provider.Remove($selId); $changed = $true
    }
    if ($changed) {
      Write-OpenCodeConfig $cfgFile $cfg
      Refresh-ExistingProvidersDropdown
      Set-Brush $controls.TxtDirectSaveStatus "Foreground" "#4ADE80"
      $controls.TxtDirectSaveStatus.Text = "Deleted '$selId' from config."
    }
  } catch {
    Set-Brush $controls.TxtDirectSaveStatus "Foreground" "#FCA5A5"
    $controls.TxtDirectSaveStatus.Text = "Delete failed: $($_.Exception.Message)"
  }
})

$controls.BtnSaveDirectProvider.Add_Click({
  Sync-SelectedModelFromUI
  $provId = Slugify-ProviderId $controls.TxtProvId.Text
  if (-not $provId) {
    Set-Brush $controls.TxtDirectSaveStatus "Foreground" "#FCA5A5"
    $controls.TxtDirectSaveStatus.Text = "Error: Provider ID is required."
    return
  }
  $baseUrl = Normalize-BaseUrl $controls.TxtBaseUrl.Text
  if (-not ($baseUrl -match '^https?://')) {
    Set-Brush $controls.TxtDirectSaveStatus "Foreground" "#FCA5A5"
    $controls.TxtDirectSaveStatus.Text = "Error: Base URL must start with http:// or https://"
    return
  }
  if ($script:DirectModels.Count -eq 0) {
    Set-Brush $controls.TxtDirectSaveStatus "Foreground" "#FCA5A5"
    $controls.TxtDirectSaveStatus.Text = "Error: Add or Fetch at least one model first."
    return
  }

  $cfgDir = $controls.TxtConfigDir.Text.Trim()
  if (-not $cfgDir) { $cfgDir = Resolve-OpenCodeConfigDir "" }
  $cfgFile = Resolve-ConfigFilePath $cfgDir

  try {
    $cfg = Read-OpenCodeConfig $cfgFile
    $verInfo = Get-OpenCodeVersionInfo (Find-OpenCodeDesktopExe)

    $useV1 = $false
    switch ($controls.CmbSchemaMode.SelectedIndex) {
      1 { $useV1 = $false }
      2 { $useV1 = $true }
      default {
        if ($verInfo.IsLegacyV1 -or ($cfg.Contains("provider") -and -not $cfg.Contains("providers"))) {
          $useV1 = $true
        }
      }
    }

    $preset = $ProtocolPresets[$controls.CmbProtocol.SelectedIndex]
    $keyVal = $controls.TxtApiKey.Password.Trim()
    if (-not $keyVal -and $script:LoadedExistingMaskKey) { $keyVal = $script:LoadedExistingMaskKey }
    $provName = if ($controls.TxtProvName.Text.Trim()) { $controls.TxtProvName.Text.Trim() } else { $provId }

    $modelsMap = [ordered]@{}
    $stdSet = @("none", "minimal", "low", "medium", "high", "xhigh", "max")
    foreach ($m in $script:DirectModels) {
      $mObj = [ordered]@{ name = $m.name }
      $mEffPreset = $preset
      if ($m.protocol -and $m.protocol -ne "inherit") {
        foreach ($pr in $ProtocolPresets) {
          if ($pr.Id -eq $m.protocol) {
            $mEffPreset = $pr
            if ($useV1) { $mObj["npm"] = $pr.PkgV1 } else { $mObj["package"] = $pr.PkgV2 }
            break
          }
        }
      }
      $lim = [ordered]@{}
      if ($m.contextLimit -and $m.contextLimit -gt 0) { $lim["context"] = [int]$m.contextLimit }
      if ($m.outputLimit -and $m.outputLimit -gt 0) { $lim["output"] = [int]$m.outputLimit }
      if ($lim.Count -gt 0) { $mObj["limit"] = $lim }

      $effs = @($m.effortLevels)
      if ($useV1) {
        if ($effs.Count -gt 0) {
          $vObj = [ordered]@{}
          foreach ($lvl in $effs) {
            $effSend = if ($lvl -eq "ultra") { if ($m.ultraTarget) { $m.ultraTarget } else { "xhigh" } } else { $lvl }
            $vObj[$lvl] = [ordered]@{ reasoningEffort = $effSend }
          }
          $mObj["variants"] = $vObj
        }
      } else {
        $stdEffs = New-Object System.Collections.ArrayList
        foreach ($lvl in $effs) { if ($stdSet -contains $lvl) { [void]$stdEffs.Add([string]$lvl) } }
        if ($stdEffs.Count -gt 0) {
          $mObj["capabilities"] = [ordered]@{
            reasoning = [ordered]@{
              supported = $true
              effort    = [string[]]$stdEffs.ToArray()
            }
          }
        }
        if ($effs -contains "ultra") {
          $effSend = if ($m.ultraTarget) { $m.ultraTarget } else { if ($mEffPreset.Id -eq "anthropic" -or $mEffPreset.Id -eq "anthropic-compatible" -or $mEffPreset.Id -eq "google") { "max" } else { "xhigh" } }
          $incArr = [string[]]@("reasoning.encrypted_content")
          $vSettings = switch ($mEffPreset.Id) {
            "anthropic"                   { [ordered]@{ thinking = [ordered]@{ type = "adaptive"; display = "summarized" }; effort = $(if ($effSend -eq "ultra") { "max" } else { $effSend }) } }
            "anthropic-compatible"        { [ordered]@{ thinking = [ordered]@{ type = "adaptive"; display = "summarized" }; effort = $(if ($effSend -eq "ultra") { "max" } else { $effSend }) } }
            "google"                      { [ordered]@{ thinkingConfig = [ordered]@{ includeThoughts = $true; thinkingLevel = $(if ($effSend -eq "ultra") { "high" } else { $effSend }) } } }
            "openai"                      { [ordered]@{ reasoningEffort = $effSend; reasoningSummary = "auto"; include = $incArr } }
            "openai-responses"            { [ordered]@{ reasoningEffort = $effSend; reasoningSummary = "auto"; include = $incArr } }
            "openai-compatible-responses" { [ordered]@{ reasoningEffort = $effSend; reasoningSummary = "auto"; include = $incArr } }
            default                       { [ordered]@{ reasoningEffort = $effSend } }
          }
          $vArr = New-Object System.Collections.ArrayList
          [void]$vArr.Add([ordered]@{ id = "ultra"; settings = $vSettings })
          $mObj["variants"] = $vArr
        }
      }
      $modelsMap[$m.id] = $mObj
    }

    if ($useV1) {
      if (-not $cfg.Contains("provider") -or -not ($cfg["provider"] -is [System.Collections.IDictionary])) {
        $cfg["provider"] = [ordered]@{}
      }
      $opts = [ordered]@{ baseURL = $baseUrl }
      if ($keyVal) { $opts["apiKey"] = $keyVal }
      $cfg["provider"][$provId] = [ordered]@{
        name    = $provName
        npm     = $preset.PkgV1
        options = $opts
        models  = $modelsMap
      }
    } else {
      if (-not $cfg.Contains("providers") -or -not ($cfg["providers"] -is [System.Collections.IDictionary])) {
        $cfg["providers"] = [ordered]@{}
      }
      $sett = [ordered]@{ baseURL = $baseUrl }
      if ($keyVal) { $sett["apiKey"] = $keyVal }
      $cfg["providers"][$provId] = [ordered]@{
        name     = $provName
        package  = $preset.PkgV2
        settings = $sett
        models   = $modelsMap
      }
    }

    if ($controls.ChkSetDefaultModel.IsChecked) {
      $firstModelId = [string]$script:DirectModels[0].id
      $cfg["model"] = "$provId/$firstModelId"
    }

    Write-OpenCodeConfig $cfgFile $cfg
    Refresh-ExistingProvidersDropdown
    $fmtLabel = if ($useV1) { "Legacy V1 (provider)" } else { "V2 (providers)" }
    Set-Brush $controls.TxtDirectSaveStatus "Foreground" "#4ADE80"
    $controls.TxtDirectSaveStatus.Text = "Saved '$provName' ($($script:DirectModels.Count) models) in $fmtLabel format to $cfgFile"
  } catch {
    Set-Brush $controls.TxtDirectSaveStatus "Foreground" "#FCA5A5"
    $controls.TxtDirectSaveStatus.Text = "Save error: $($_.Exception.Message)"
  }
})

# Initial State
Refresh-Environment
switch ($InitialTab) {
  "Setup"    { Select-NavTab "Setup" }
  "WhatsNew" { Select-NavTab "WhatsNew" }
  default    { Select-NavTab "Install" }
}
Append-Log "Ready. Click 'Install / Update Plugin' to install Custom Providers v$($controls.TxtPluginVerBadge.Text.TrimStart('v'))."

[void]$window.ShowDialog()
exit 0
