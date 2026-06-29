function Get-WhatsAppDebuggerBaseUrl {
    $PortFile = Join-Path $env:LOCALAPPDATA "Packages\5319275A.WhatsAppDesktop_cv1g1gvanyjgm\LocalCache\EBWebView\DevToolsActivePort"
    if (Test-Path $PortFile) {
        $Port = (Get-Content $PortFile -TotalCount 1).Trim()
        if ($Port) {
            return "http://127.0.0.1:$Port"
        }
    }

    return "http://127.0.0.1:9222"
}

$BaseUrl = Get-WhatsAppDebuggerBaseUrl
$response = Invoke-RestMethod -Uri "$BaseUrl/json/list"
$target = $response | Where-Object { $_.type -eq 'page' -and ($_.title -like '*WhatsApp*' -or $_.url -like '*web.whatsapp.com*') }
if (-not $target -and $BaseUrl -notlike "*:9222") {
    $target = $response | Where-Object { $_.type -eq 'page' } | Select-Object -First 1
}
if ($target) {
    $wsUrl = $target.webSocketDebuggerUrl
    $ws = New-Object System.Net.WebSockets.ClientWebSocket
    $cts = New-Object System.Threading.CancellationTokenSource
    $uri = New-Object System.Uri($wsUrl)
    $task = $ws.ConnectAsync($uri, $cts.Token)
    $task.Wait()
    
    $payload = @{
        id = 1
        method = "Page.reload"
    } | ConvertTo-Json
    
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($payload)
    $segment = [System.ArraySegment[byte]]::new($bytes)
    $sendTask = $ws.SendAsync($segment, [System.Net.WebSockets.WebSocketMessageType]::Text, $true, $cts.Token)
    $sendTask.Wait()
    
    $ws.CloseAsync([System.Net.WebSockets.WebSocketCloseStatus]::NormalClosure, "Done", $cts.Token).Wait()
    Write-Host "WhatsApp Web reloaded successfully."
} else {
    Write-Host "WhatsApp target not found."
}
