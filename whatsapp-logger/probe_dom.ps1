function Get-WhatsAppDebuggerBaseUrl {
    $PortFile = Join-Path $env:LOCALAPPDATA "Packages\5319275A.WhatsAppDesktop_cv1g1gvanyjgm\LocalCache\EBWebView\DevToolsActivePort"
    if (Test-Path $PortFile) {
        $Port = (Get-Content $PortFile -TotalCount 1).Trim()
        if ($Port) { return "http://127.0.0.1:$Port" }
    }
    return "http://127.0.0.1:9222"
}

$BaseUrl = Get-WhatsAppDebuggerBaseUrl
$response = Invoke-RestMethod -Uri "$BaseUrl/json/list"
$target = $response | Where-Object { $_.type -eq 'page' -and ($_.title -like '*WhatsApp*' -or $_.url -like '*web.whatsapp.com*') }
if (-not $target) { $target = $response | Where-Object { $_.type -eq 'page' } | Select-Object -First 1 }
if (-not $target) { Write-Error "WhatsApp target not found."; exit 1 }
$wsUrl = $target.webSocketDebuggerUrl

$ws = New-Object System.Net.WebSockets.ClientWebSocket
$cts = New-Object System.Threading.CancellationTokenSource
$uri = New-Object System.Uri($wsUrl)
$ws.ConnectAsync($uri, $cts.Token).Wait()

$expression = @"
(function () {
    const out = { wpp: !!window.WPP, activeChat: null, isGroup: null, samples: [] };
    try {
        const c = window.WPP && window.WPP.chat && window.WPP.chat.getActiveChat ? window.WPP.chat.getActiveChat() : null;
        out.activeChat = c && c.id ? (c.id._serialized || String(c.id)) : null;
        out.isGroup = c ? !!c.isGroup : null;
    } catch (e) { out.activeChatErr = String(e); }

    const bubbles = Array.prototype.slice.call(document.querySelectorAll('#main [data-id]')).slice(-60);
    for (const b of bubbles) {
        const txt = b.textContent || '';
        const isDel = txt.indexOf('This message was deleted') !== -1;
        const isEdit = !isDel && Array.prototype.some.call(b.querySelectorAll('span'), s => (s.textContent || '').trim() === 'Edited');
        if (!isDel && !isEdit) continue;

        const sels = Array.prototype.map.call(b.querySelectorAll('span.selectable-text'), s => (s.textContent || '').slice(0, 50));
        const quoted = b.querySelector('[data-testid="quoted-message"], [aria-label][role="button"] , div[class*="quoted"], div[class*="Quoted"]');

        let node = b, chain = [];
        for (let i = 0; i < 6 && node; i++) {
            chain.push({ tag: node.tagName, cls: (node.className || '').toString().slice(0, 70), dir: node.getAttribute ? node.getAttribute('dir') : null });
            node = node.parentElement;
        }

        out.samples.push({
            dataId: b.getAttribute('data-id'),
            kind: isDel ? 'deleted' : 'edited',
            selectableTexts: sels,
            firstVsLastDiffer: sels.length > 1 ? (sels[0] !== sels[sels.length - 1]) : false,
            hasQuoted: !!quoted,
            quotedCls: quoted ? (quoted.className || '').toString().slice(0, 70) : null,
            inOut: b.closest('.message-in') ? 'in' : (b.closest('.message-out') ? 'out' : '?'),
            classChain: chain
        });
        if (out.samples.length >= 12) break;
    }
    return out;
})()
"@

$payload = @{ id = 1; method = "Runtime.evaluate"; params = @{ expression = $expression; returnByValue = $true; awaitPromise = $true } } | ConvertTo-Json -Depth 5
$bytes = [System.Text.Encoding]::UTF8.GetBytes($payload)
$ws.SendAsync([System.ArraySegment[byte]]::new($bytes), [System.Net.WebSockets.WebSocketMessageType]::Text, $true, $cts.Token).Wait()

# Accumulate the full frame (DevTools can fragment large responses)
$sb = New-Object System.Text.StringBuilder
do {
    $buffer = New-Object Byte[] 131072
    $seg = [System.ArraySegment[byte]]::new($buffer)
    $res = $ws.ReceiveAsync($seg, $cts.Token)
    $res.Wait()
    [void]$sb.Append([System.Text.Encoding]::UTF8.GetString($buffer, 0, $res.Result.Count))
} while (-not $res.Result.EndOfMessage)

$json = $sb.ToString()
$jsonObj = ConvertFrom-Json $json
$jsonObj.result.result.value | ConvertTo-Json -Depth 8

$ws.CloseAsync([System.Net.WebSockets.WebSocketCloseStatus]::NormalClosure, "Done", $cts.Token).Wait()
