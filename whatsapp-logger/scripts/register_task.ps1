param(
    [string]$LoggerPath,
    [string]$LauncherPath
)

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Definition

# 1. Resolve executable path if not specified
if (-not $LoggerPath) {
    $LoggerPath = Resolve-Path "$ScriptDir\..\target\release\whatsapp-rewind.exe" -ErrorAction SilentlyContinue
    if (-not $LoggerPath) {
        $LoggerPath = Resolve-Path "$ScriptDir\..\target\debug\whatsapp-rewind.exe" -ErrorAction SilentlyContinue
    }
    if (-not $LoggerPath) {
        $LoggerPath = Resolve-Path "$ScriptDir\..\target\release\whatsapp-logger.exe" -ErrorAction SilentlyContinue
    }
    if (-not $LoggerPath) {
        $LoggerPath = Resolve-Path "$ScriptDir\..\target\debug\whatsapp-logger.exe" -ErrorAction SilentlyContinue
    }
}

if (-not $LoggerPath) {
    Write-Error "Could not find whatsapp-rewind.exe in target/release or target/debug. Please build the project first or provide a -LoggerPath."
    exit 1
}

$LoggerPath = (Resolve-Path $LoggerPath).Path
if (-not $LauncherPath) {
    $LauncherPath = Join-Path $ScriptDir "start-whatsapp-rewind.ps1"
}
$LauncherPath = (Resolve-Path $LauncherPath).Path
Write-Host "Registering WhatsApp Rewind launcher at: $LauncherPath"
Write-Host "Logger executable: $LoggerPath"

function Install-StartupShortcut {
    param(
        [Parameter(Mandatory=$true)][string]$TargetPath,
        [Parameter(Mandatory=$true)][string]$LoggerPath
    )

    $StartupDir = [Environment]::GetFolderPath("Startup")
    if (-not $StartupDir) {
        throw "Could not resolve the current user's Startup folder."
    }

    $ShortcutPath = Join-Path $StartupDir "WhatsApp Rewind.lnk"
    $Shell = New-Object -ComObject WScript.Shell
    $Shortcut = $Shell.CreateShortcut($ShortcutPath)
    $Shortcut.TargetPath = "powershell.exe"
    $Shortcut.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$TargetPath`" -LoggerPath `"$LoggerPath`""
    $Shortcut.WorkingDirectory = Split-Path -Parent $TargetPath
    $Shortcut.WindowStyle = 7
    $Shortcut.Description = "Starts WhatsApp Rewind before WhatsApp Desktop"
    $Shortcut.Save()
    Write-Host "Installed per-user Startup shortcut: $ShortcutPath"
}

# 2. Ensure environment variable is configured for remote debugging in WebView2
$EnvVarName = "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"
$CurrentVal = [Environment]::GetEnvironmentVariable($EnvVarName, "User")
$WebView2PolicyPath = "HKCU:\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments"
$LegacyLoaderOverrideBasePath = "HKCU:\Software\Policies\Microsoft\EmbeddedBrowserWebView\LoaderOverride"
$WebView2DebugArgs = "--remote-debugging-port=0 --remote-allow-origins=*"
$WhatsAppHostExe = "WhatsApp.Root.exe"
$WhatsAppAumid = "5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App"
$MigratedWhatsAppArgs = ""

if ($CurrentVal) {
    Write-Host "Removing global $EnvVarName so WebView2 can use app-specific registry overrides..."
    $CleanedVal = ($CurrentVal `
        -replace "(^|\s)--remote-debugging-port(=|\s+)\S+", "" `
        -replace "(^|\s)--remote-allow-origins(=|\s+)\S+", "" `
        -replace "\s{2,}", " ").Trim()

    [Environment]::SetEnvironmentVariable($EnvVarName, $null, "User")
    Remove-Item Env:\WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS -ErrorAction SilentlyContinue

    if ($CleanedVal) {
        $MigratedWhatsAppArgs = $CleanedVal
        Write-Warning "Will migrate remaining global WebView2 flags to the WhatsApp-only policy if registry access is available: $CleanedVal"
    } else {
        Write-Host "Removed $EnvVarName."
    }
} else {
    Write-Host "No global WebView2 remote debugging environment variable is configured."
}

$WebView2Args = "$MigratedWhatsAppArgs $WebView2DebugArgs".Trim()
Write-Host "Configuring WhatsApp-only WebView2 debugging policy..."

try {
    New-Item -Path $WebView2PolicyPath -Force -ErrorAction Stop | Out-Null
    New-ItemProperty -Path $WebView2PolicyPath -Name $WhatsAppHostExe -Value $WebView2Args -PropertyType String -Force -ErrorAction Stop | Out-Null
    New-ItemProperty -Path $WebView2PolicyPath -Name $WhatsAppAumid -Value $WebView2Args -PropertyType String -Force -ErrorAction Stop | Out-Null

    foreach ($AppId in @($WhatsAppAumid, $WhatsAppHostExe)) {
        $OverridePath = Join-Path $LegacyLoaderOverrideBasePath $AppId
        if (Test-Path $OverridePath) {
            Remove-ItemProperty -Path $OverridePath -Name "additionalBrowserArguments" -ErrorAction SilentlyContinue
        }
    }

    Write-Host "WebView2 arguments configured for WhatsApp only: $WebView2Args"
} catch {
    Write-Warning "Could not write the WebView2 policy registry key: $_"
    Write-Warning "Falling back to a global dynamic WebView2 debug port. This is less scoped, but avoids fixed-port collisions."
    [Environment]::SetEnvironmentVariable($EnvVarName, $WebView2DebugArgs, "User")
    $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = $WebView2DebugArgs
    Write-Host "Set $EnvVarName=$WebView2DebugArgs"
}

Write-Host "WhatsApp Rewind launcher will start the logger first, then start WhatsApp Desktop."

# 3. Create the XML task definition
$XmlTemplate = @"
<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>Starts WhatsApp Rewind before WhatsApp Desktop</Description>
  </RegistrationInfo>
  <Triggers>
    <LogonTrigger>
      <Enabled>true</Enabled>
      <Delay>PT10S</Delay>
    </LogonTrigger>
    <EventTrigger>
      <Enabled>true</Enabled>
      <Subscription>&lt;QueryList&gt;&lt;Query Id="0" Path="Microsoft-Windows-TWinUI/Operational"&gt;&lt;Select Path="Microsoft-Windows-TWinUI/Operational"&gt;*[System[(EventID=1621)]] and *[EventData[Data[@Name='ApplicationId']='5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App']]&lt;/Select&gt;&lt;/Query&gt;&lt;/QueryList&gt;</Subscription>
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
    <StartWhenAvailable>false</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <IdleSettings>
      <StopOnIdleEnd>true</StopOnIdleEnd>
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
      <Command>powershell.exe</Command>
      <Arguments>-NoProfile -ExecutionPolicy Bypass -File "$LauncherPath" -LoggerPath "$LoggerPath"</Arguments>
    </Exec>
  </Actions>
</Task>
"@

# 4. Register the task using Register-ScheduledTask
Write-Host "Registering task 'WhatsAppRewind' in Task Scheduler..."
try {
    Register-ScheduledTask -TaskName "WhatsAppRewind" -Xml $XmlTemplate -Force -ErrorAction Stop | Out-Null
    Write-Host "Task successfully registered!"
    Write-Host "Use the WhatsApp Rewind shortcut/task to launch WhatsApp with the logger already running."
} catch {
    Write-Warning "Failed to register or update the scheduled task: $_"
    $ExistingTask = Get-ScheduledTask -TaskName "WhatsAppRewind" -ErrorAction SilentlyContinue
    if ($ExistingTask) {
        Write-Warning "An existing WhatsAppRewind task is present, but it may not include the newest launcher action."
    }

    try {
        Install-StartupShortcut -TargetPath $LauncherPath -LoggerPath $LoggerPath
        Write-Host "Startup fallback installed. WhatsApp Rewind will start before WhatsApp on sign-in."
    } catch {
        Write-Error "Failed to install Startup shortcut fallback: $_"
        exit 1
    }
}
