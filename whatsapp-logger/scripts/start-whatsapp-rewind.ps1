param(
    [string]$LoggerPath,
    [switch]$RestartWhatsApp
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Definition
$WhatsAppAumid = "5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App"
$WebView2DebugArgs = "--remote-debugging-port=0 --remote-allow-origins=*"
$EnvVarName = "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"
$WebView2PolicyPath = "HKCU:\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments"
$LegacyLoaderOverrideBasePath = "HKCU:\Software\Policies\Microsoft\EmbeddedBrowserWebView\LoaderOverride"
$WhatsAppHostExe = "WhatsApp.Root.exe"

function Resolve-LoggerPath {
    param([string]$PathFromArgs)

    if ($PathFromArgs) {
        return (Resolve-Path $PathFromArgs).Path
    }

    foreach ($Candidate in @(
        "$ScriptDir\..\target\release\whatsapp-rewind.exe",
        "$ScriptDir\..\target\debug\whatsapp-rewind.exe",
        "$ScriptDir\..\target\release\whatsapp-logger.exe",
        "$ScriptDir\..\target\debug\whatsapp-logger.exe"
    )) {
        $Resolved = Resolve-Path $Candidate -ErrorAction SilentlyContinue
        if ($Resolved) {
            return $Resolved.Path
        }
    }

    throw "Could not find whatsapp-rewind.exe. Build it first with: cargo build --release"
}

function Set-WhatsAppWebView2Debugging {
    $CurrentVal = [Environment]::GetEnvironmentVariable($EnvVarName, "User")
    $MigratedWhatsAppArgs = ""

    if ($CurrentVal) {
        $CleanedVal = ($CurrentVal `
            -replace "(^|\s)--remote-debugging-port(=|\s+)\S+", "" `
            -replace "(^|\s)--remote-allow-origins(=|\s+)\S+", "" `
            -replace "\s{2,}", " ").Trim()

        [Environment]::SetEnvironmentVariable($EnvVarName, $null, "User")
        Remove-Item Env:\WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS -ErrorAction SilentlyContinue
        $MigratedWhatsAppArgs = $CleanedVal
    }

    $WebView2Args = "$MigratedWhatsAppArgs $WebView2DebugArgs".Trim()

    try {
        New-Item -Path $WebView2PolicyPath -Force -ErrorAction Stop | Out-Null
        foreach ($Name in @($WhatsAppHostExe, $WhatsAppAumid)) {
            New-ItemProperty -Path $WebView2PolicyPath -Name $Name -Value $WebView2Args -PropertyType String -Force -ErrorAction Stop | Out-Null
        }

        foreach ($AppId in @($WhatsAppAumid, $WhatsAppHostExe)) {
            $OverridePath = Join-Path $LegacyLoaderOverrideBasePath $AppId
            if (Test-Path $OverridePath) {
                Remove-ItemProperty -Path $OverridePath -Name "additionalBrowserArguments" -ErrorAction SilentlyContinue
            }
        }
        Write-Host "Configured WhatsApp-only WebView2 debug arguments."
    } catch {
        Write-Warning "Could not write WhatsApp-only WebView2 policy: $_"
        Write-Warning "Falling back to user-level dynamic WebView2 debug arguments."
        [Environment]::SetEnvironmentVariable($EnvVarName, $WebView2DebugArgs, "User")
        $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = $WebView2DebugArgs
    }
}

function Start-Logger {
    param([Parameter(Mandatory=$true)][string]$Path)

    $existing = Get-Process -Name "whatsapp-rewind","whatsapp-logger" -ErrorAction SilentlyContinue
    if ($existing) {
        Write-Host "WhatsApp Rewind logger is already running."
        return
    }

    $workDir = Split-Path -Parent $Path
    Start-Process -FilePath $Path -ArgumentList "--log-level info" -WorkingDirectory $workDir -WindowStyle Hidden | Out-Null
    Write-Host "Started WhatsApp Rewind logger before WhatsApp."
}

function Start-WhatsApp {
    if ($RestartWhatsApp) {
        Get-Process -Name "WhatsApp","WhatsApp.Root","msedgewebview2" -ErrorAction SilentlyContinue |
            Where-Object {
                $_.ProcessName -like "WhatsApp*" -or
                ($_.Path -and $_.Path -like "*WhatsApp*")
            } |
            Stop-Process -Force -ErrorAction SilentlyContinue
        Start-Sleep -Milliseconds 700
    }

    Start-Process "shell:AppsFolder\$WhatsAppAumid" | Out-Null
    Write-Host "Started WhatsApp Desktop."
}

$ResolvedLoggerPath = Resolve-LoggerPath -PathFromArgs $LoggerPath
Set-WhatsAppWebView2Debugging
Start-Logger -Path $ResolvedLoggerPath
Start-WhatsApp
