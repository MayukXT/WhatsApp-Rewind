function Get-Base { $f = Join-Path $env:LOCALAPPDATA "Packages\5319275A.WhatsAppDesktop_cv1g1gvanyjgm\LocalCache\EBWebView\DevToolsActivePort"; if (Test-Path $f) { $p = (Get-Content $f -TotalCount 1).Trim(); if ($p) { return "http://127.0.0.1:$p" } }; return "http://127.0.0.1:9222" }
$base = Get-Base
$targets = Invoke-RestMethod -Uri "$base/json/list" | Where-Object { $_.type -eq 'page' }

$expr = @"
(function(){
  return JSON.stringify({
    url: location.href.slice(0,80),
    main: !!document.querySelector('#main'),
    dataIds: document.querySelectorAll('[data-id]').length,
    mainDataIds: document.querySelectorAll('#main [data-id]').length,
    plugin: !!window.__whatsappLoggerPlugin,
    badges: document.querySelectorAll('.whatsapp-logger-badge-btn').length,
    deletedText: (document.body.innerText||'').indexOf('This message was deleted')!==-1
  });
})()
"@

foreach ($t in $targets) {
    $out = [ordered]@{ title = $t.title; tid = $t.id.Substring(0,8) }
    try {
        $ws = New-Object System.Net.WebSockets.ClientWebSocket
        $cts = New-Object System.Threading.CancellationTokenSource
        $ws.ConnectAsync((New-Object System.Uri($t.webSocketDebuggerUrl)), $cts.Token).Wait()
        $payload = @{ id = 1; method = "Runtime.evaluate"; params = @{ expression = $expr; returnByValue = $true } } | ConvertTo-Json -Depth 5
        $bytes = [System.Text.Encoding]::UTF8.GetBytes($payload)
        $ws.SendAsync([System.ArraySegment[byte]]::new($bytes), [System.Net.WebSockets.WebSocketMessageType]::Text, $true, $cts.Token).Wait()
        $sb = New-Object System.Text.StringBuilder
        do { $buf = New-Object Byte[] 32768; $r = $ws.ReceiveAsync([System.ArraySegment[byte]]::new($buf), $cts.Token); $r.Wait(); [void]$sb.Append([System.Text.Encoding]::UTF8.GetString($buf, 0, $r.Result.Count)) } while (-not $r.Result.EndOfMessage)
        $val = (ConvertFrom-Json $sb.ToString()).result.result.value
        $out.eval = $val
        $ws.CloseAsync([System.Net.WebSockets.WebSocketCloseStatus]::NormalClosure, "x", $cts.Token).Wait()
    } catch { $out.err = $_.Exception.Message }
    [pscustomobject]$out | ConvertTo-Json -Compress
}
