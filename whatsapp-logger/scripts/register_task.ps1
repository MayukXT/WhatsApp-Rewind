#requires -Version 5.1
<#
    WhatsApp Rewind - autostart setup (run once, interactively).

    Goal: the logger runs SILENTLY in the background and attaches to WhatsApp
    whenever it opens - at sign-in OR when the user launches WhatsApp manually.

    How it stays windowless:
      * The release binary is built with windows_subsystem = "windows", so it has
        NO console. We launch that EXE DIRECTLY (never via powershell.exe), so no
        terminal window is ever shown.

    How WhatsApp exposes its CDP port for any launch:
      * We write WhatsApp-scoped WebView2 "AdditionalBrowserArguments" into the
        per-user policy registry (read live every time WhatsApp's WebView2 starts,
        regardless of who launches it). A global user env var is kept only as a
        fallback so a fresh install keeps working before the next sign-in.

    The logger is a persistent, single-instance background process, so it does
    NOT launch or restart WhatsApp - it simply waits and attaches.
#>
param(
    [string]$LoggerPath
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Definition

$WhatsAppAumid  = "5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App"
$WebView2Key    = "HKCU:\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments"
$LegacyLoaderKey= "HKCU:\Software\Policies\Microsoft\EmbeddedBrowserWebView\LoaderOverride"
$DebugArgs      = "--remote-debugging-port=0 --remote-allow-origins=*"
$EnvVarName     = "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"
$TaskName       = "WhatsAppRewind"

# ---------------------------------------------------------------------------
# 1. Resolve the GUI (windowless) release binary.
# ---------------------------------------------------------------------------
function Resolve-LoggerPath {
    param([string]$PathFromArgs)

    if ($PathFromArgs) { return (Resolve-Path $PathFromArgs).Path }

    $release = Resolve-Path "$ScriptDir\..\target\release\whatsapp-rewind.exe" -ErrorAction SilentlyContinue
    if ($release) { return $release.Path }

    Write-Warning "Release binary not found. Build it first for a windowless run:"
    Write-Warning "    cargo build --release"
    $debug = Resolve-Path "$ScriptDir\..\target\debug\whatsapp-rewind.exe" -ErrorAction SilentlyContinue
    if ($debug) {
        Write-Warning "Falling back to the DEBUG binary - it WILL show a console window."
        return $debug.Path
    }
    throw "Could not find whatsapp-rewind.exe. Build it first: cargo build --release"
}

# ---------------------------------------------------------------------------
# 2. WebView2 debugging: WhatsApp-scoped policy registry (+ env fallback).
# ---------------------------------------------------------------------------
function Enable-WhatsAppWebView2Debugging {
    $registryOk = $false
    try {
        New-Item -Path $WebView2Key -Force -ErrorAction Stop | Out-Null
        # Cover every name WhatsApp's WebView2 host may match. Extra names are
        # harmless - WebView2 only honors the one matching the real host exe.
        foreach ($name in @("WhatsApp.exe", "WhatsApp.Root.exe", $WhatsAppAumid)) {
            New-ItemProperty -Path $WebView2Key -Name $name -Value $DebugArgs -PropertyType String -Force -ErrorAction Stop | Out-Null
        }
        # Drop any stale legacy loader override that could fight the policy.
        foreach ($appId in @($WhatsAppAumid, "WhatsApp.Root.exe")) {
            $p = Join-Path $LegacyLoaderKey $appId
            if (Test-Path $p) { Remove-ItemProperty -Path $p -Name "additionalBrowserArguments" -ErrorAction SilentlyContinue }
        }
        $registryOk = $true
        Write-Host "[ok] WhatsApp-scoped WebView2 debugging configured (policy registry)."
    } catch {
        Write-Warning "Could not write the WebView2 policy registry key: $_"
    }

    # Keep / set a user-scoped global fallback. With port=0 (dynamic) there is no
    # fixed-port collision; scan.rs reads WhatsApp's own DevToolsActivePort file.
    $current = [Environment]::GetEnvironmentVariable($EnvVarName, "User")
    if (-not $registryOk -or -not $current) {
        [Environment]::SetEnvironmentVariable($EnvVarName, $DebugArgs, "User")
        $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = $DebugArgs
        Write-Host "[ok] Global WebView2 debug fallback set ($EnvVarName)."
    } else {
        Write-Host "[ok] Existing global WebView2 debug fallback kept."
    }
}

# ---------------------------------------------------------------------------
# 3. Per-user Startup shortcut -> launch the EXE DIRECTLY (no PowerShell window).
# ---------------------------------------------------------------------------
function Install-StartupShortcut {
    param([Parameter(Mandatory)][string]$ExePath)

    $startupDir = [Environment]::GetFolderPath("Startup")
    if (-not $startupDir) { throw "Could not resolve the current user's Startup folder." }

    $shortcutPath = Join-Path $startupDir "WhatsApp Rewind.lnk"
    $shell = New-Object -ComObject WScript.Shell
    $sc = $shell.CreateShortcut($shortcutPath)
    $sc.TargetPath       = $ExePath
    $sc.Arguments        = "--log-level info"
    $sc.WorkingDirectory = Split-Path -Parent $ExePath
    $sc.WindowStyle      = 1   # irrelevant: GUI-subsystem exe shows no window
    $sc.Description      = "WhatsApp Rewind - runs hidden in the background"
    $sc.Save()
    Write-Host "[ok] Startup shortcut installed (launches the exe directly): $shortcutPath"
}

# ---------------------------------------------------------------------------
# 4. Scheduled task: action runs the EXE directly; logon + WhatsApp-launch triggers.
# ---------------------------------------------------------------------------
function Register-RewindTask {
    param([Parameter(Mandatory)][string]$ExePath)

    $xml = @"
<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>Runs WhatsApp Rewind silently in the background and attaches to WhatsApp.</Description>
  </RegistrationInfo>
  <Triggers>
    <LogonTrigger>
      <Enabled>true</Enabled>
      <Delay>PT5S</Delay>
    </LogonTrigger>
    <EventTrigger>
      <Enabled>true</Enabled>
      <Subscription>&lt;QueryList&gt;&lt;Query Id="0" Path="Microsoft-Windows-TWinUI/Operational"&gt;&lt;Select Path="Microsoft-Windows-TWinUI/Operational"&gt;*[System[(EventID=1621)]] and *[EventData[Data[@Name='ApplicationId']='$WhatsAppAumid']]&lt;/Select&gt;&lt;/Query&gt;&lt;/QueryList&gt;</Subscription>
    </EventTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <IdleSettings>
      <StopOnIdleEnd>false</StopOnIdleEnd>
      <RestartOnIdle>false</RestartOnIdle>
    </IdleSettings>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>true</Hidden>
    <RestartOnFailure>
      <Interval>PT1M</Interval>
      <Count>3</Count>
    </RestartOnFailure>
    <RunOnlyIfIdle>false</RunOnlyIfIdle>
    <WakeToRun>false</WakeToRun>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>7</Priority>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>"$ExePath"</Command>
      <Arguments>--log-level info</Arguments>
      <WorkingDirectory>$(Split-Path -Parent $ExePath)</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
"@

    Register-ScheduledTask -TaskName $TaskName -Xml $xml -Force -ErrorAction Stop | Out-Null
    Write-Host "[ok] Scheduled task '$TaskName' registered (logon + WhatsApp-launch triggers)."
}

# ---------------------------------------------------------------------------
# 5. Start the logger now (hidden) and clear any stray console build.
# ---------------------------------------------------------------------------
function Start-LoggerNow {
    param([Parameter(Mandatory)][string]$ExePath)

    # Kill the old console-subsystem build if it's lingering (this is the
    # "terminal" the user used to see).
    Get-Process -Name "whatsapp-logger" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue

    if (Get-Process -Name "whatsapp-rewind" -ErrorAction SilentlyContinue) {
        Write-Host "[ok] WhatsApp Rewind is already running."
        return
    }
    Start-Process -FilePath $ExePath -ArgumentList "--log-level info" `
        -WorkingDirectory (Split-Path -Parent $ExePath) -WindowStyle Hidden | Out-Null
    Write-Host "[ok] WhatsApp Rewind started (hidden, no window)."
}

# ---------------------------------------------------------------------------
# Run
# ---------------------------------------------------------------------------
$exe = Resolve-LoggerPath -PathFromArgs $LoggerPath
Write-Host "Logger executable: $exe"

Enable-WhatsAppWebView2Debugging

try {
    Register-RewindTask -ExePath $exe
    # The task supersedes the Startup shortcut. Remove any stale shortcut (e.g. an
    # older one that launched powershell.exe) so nothing flashes a window at logon.
    $staleShortcut = Join-Path ([Environment]::GetFolderPath("Startup")) "WhatsApp Rewind.lnk"
    if (Test-Path $staleShortcut) {
        Remove-Item $staleShortcut -Force -ErrorAction SilentlyContinue
        Write-Host "[ok] Removed stale Startup shortcut (the scheduled task is used instead)."
    }
} catch {
    Write-Warning "Scheduled-task registration failed ($_). Using the Startup-shortcut fallback."
    Install-StartupShortcut -ExePath $exe
}

Start-LoggerNow -ExePath $exe

Write-Host ""
Write-Host "Done. WhatsApp Rewind will start hidden at sign-in and attach to WhatsApp."
Write-Host "IMPORTANT: restart WhatsApp once now so its WebView2 picks up the debug port:"
Write-Host "    - Quit WhatsApp from the tray, then reopen it normally."
Write-Host "Logs: %LOCALAPPDATA%\WhatsAppRewind\whatsapp-rewind.log"
