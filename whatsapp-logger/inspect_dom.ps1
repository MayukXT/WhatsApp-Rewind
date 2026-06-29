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
if (-not $target) {
    Write-Error "WhatsApp target not found."
    exit 1
}
$wsUrl = $target.webSocketDebuggerUrl

$ws = New-Object System.Net.WebSockets.ClientWebSocket
$cts = New-Object System.Threading.CancellationTokenSource
$uri = New-Object System.Uri($wsUrl)
$task = $ws.ConnectAsync($uri, $cts.Token)
$task.Wait()

$expression = @"
(function() {
    const btn = document.querySelector('.whatsapp-logger-inline-btn');
    if (!btn) return { error: "No inline button found on screen" };
    
    const initialText = btn.textContent.trim();
    btn.click();
    
    return new Promise((resolve) => {
        setTimeout(() => {
            const afterText = btn.textContent.trim();
            const card = document.querySelector('.whatsapp-logger-expanded-card');
            resolve({
                initialText,
                afterText,
                cardExists: !!card,
                cardHTML: card ? card.outerHTML : null
            });
        }, 1500);
    });
})()
"@

$payload = @{
    id = 1
    method = "Runtime.evaluate"
    params = @{
        expression = $expression
        returnByValue = $true
        awaitPromise = $true
    }
} | ConvertTo-Json

$bytes = [System.Text.Encoding]::UTF8.GetBytes($payload)
$segment = [System.ArraySegment[byte]]::new($bytes)
$sendTask = $ws.SendAsync($segment, [System.Net.WebSockets.WebSocketMessageType]::Text, $true, $cts.Token)
$sendTask.Wait()

$buffer = New-Object Byte[] 65536
$segment = [System.ArraySegment[byte]]::new($buffer)
$receiveTask = $ws.ReceiveAsync($segment, $cts.Token)
$receiveTask.Wait()

$resultBytes = $buffer[0..($receiveTask.Result.Count - 1)]
$json = [System.Text.Encoding]::UTF8.GetString($resultBytes)
$jsonObj = ConvertFrom-Json $json
$jsonObj.result.result.value | ConvertTo-Json -Depth 6

$closeTask = $ws.CloseAsync([System.Net.WebSockets.WebSocketCloseStatus]::NormalClosure, "Done", $cts.Token)
$closeTask.Wait()
