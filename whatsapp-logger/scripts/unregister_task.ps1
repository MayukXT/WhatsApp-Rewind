#requires -Version 5.1
<#
    WhatsApp Rewind - remove autostart and stop the background logger.
    Pass -KeepDebugging to leave the WebView2 debug configuration in place.
#>
param(
    [switch]$KeepDebugging
)

$WhatsAppAumid = "5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App"
$WebView2Key   = "HKCU:\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments"
$EnvVarName    = "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"

# 1. Stop the running logger (old and new names).
Get-Process -Name "whatsapp-rewind","whatsapp-logger" -ErrorAction SilentlyContinue |
    Stop-Process -Force -ErrorAction SilentlyContinue
Write-Host "[ok] Stopped any running logger process."

# 2. Remove scheduled tasks.
foreach ($TaskName in @("WhatsAppRewind", "WhatsAppMessageLogger")) {
    try {
        Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction Stop
        Write-Host "[ok] Unregistered task '$TaskName'."
    } catch {
        # Not registered - fine.
    }
}

# 3. Remove the Startup shortcut.
$shortcut = Join-Path ([Environment]::GetFolderPath("Startup")) "WhatsApp Rewind.lnk"
if (Test-Path $shortcut) { Remove-Item $shortcut -Force; Write-Host "[ok] Removed Startup shortcut." }

# 4. Remove WebView2 debugging (unless asked to keep it).
if (-not $KeepDebugging) {
    if (Test-Path $WebView2Key) {
        foreach ($name in @("WhatsApp.exe", "WhatsApp.Root.exe", $WhatsAppAumid)) {
            Remove-ItemProperty -Path $WebView2Key -Name $name -ErrorAction SilentlyContinue
        }
        Write-Host "[ok] Removed WhatsApp WebView2 debug policy values."
    }
    if ([Environment]::GetEnvironmentVariable($EnvVarName, "User")) {
        [Environment]::SetEnvironmentVariable($EnvVarName, $null, "User")
        Remove-Item Env:\WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS -ErrorAction SilentlyContinue
        Write-Host "[ok] Removed global WebView2 debug env var."
    }
    Write-Host "Note: restart WhatsApp for the debug port to fully go away."
}

Write-Host "Done."
