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

$ws = New-Object System.Net.WebSockets.ClientWebSocket
$cts = New-Object System.Threading.CancellationTokenSource
$ws.ConnectAsync((New-Object System.Uri($target.webSocketDebuggerUrl)), $cts.Token).Wait()

$expression = @"
(function () {
    const r = {
        styles: !!document.getElementById('whatsapp-logger-styles'),
        plugin: !!window.__whatsappLoggerPlugin,
        badges: document.querySelectorAll('.whatsapp-logger-badge-btn').length
    };
    // Prefer a message we KNOW is captured (edited "No"); else any on-screen badge.
    const known = document.querySelector('[data-id="3EB0A1CB94E6B27CD23DCE"] .whatsapp-logger-badge-btn');
    const all = Array.prototype.slice.call(document.querySelectorAll('.whatsapp-logger-badge-btn'));
    const b = known || all.find(x => { const t = x.getBoundingClientRect().top; return t > 140 && t < window.innerHeight - 180; }) || all[all.length - 1];
    if (!b) return Promise.resolve(Object.assign(r, { note: 'no badge on screen' }));
    b.scrollIntoView({ block: 'center' });
    b.classList.add('active'); b.style.opacity = '1';
    b.click();
    return new Promise(res => setTimeout(() => {
        const card = document.querySelector('.whatsapp-logger-card');
        r.cardOpened = !!card;
        if (card) {
            r.cardHTML = card.innerHTML.replace(/\s+/g, ' ').slice(0, 600);
            const vf = card.querySelector('.whatsapp-logger-full-btn');
            if (vf) vf.click();
        }
        setTimeout(() => {
            const dr = document.getElementById('whatsapp-logger-drawer');
            r.drawerOpen = dr ? dr.classList.contains('open') : false;
            if (dr) r.drawerHTML = dr.querySelector('.whatsapp-logger-drawer-body').innerHTML.replace(/\s+/g, ' ').slice(0, 800);
            document.body.click();
            res(r);
        }, 300);
    }, 2500));
})()
"@

$payload = @{ id = 1; method = "Runtime.evaluate"; params = @{ expression = $expression; returnByValue = $true; awaitPromise = $true } } | ConvertTo-Json -Depth 5
$bytes = [System.Text.Encoding]::UTF8.GetBytes($payload)
$ws.SendAsync([System.ArraySegment[byte]]::new($bytes), [System.Net.WebSockets.WebSocketMessageType]::Text, $true, $cts.Token).Wait()

$sb = New-Object System.Text.StringBuilder
do {
    $buffer = New-Object Byte[] 131072
    $res = $ws.ReceiveAsync([System.ArraySegment[byte]]::new($buffer), $cts.Token); $res.Wait()
    [void]$sb.Append([System.Text.Encoding]::UTF8.GetString($buffer, 0, $res.Result.Count))
} while (-not $res.Result.EndOfMessage)

(ConvertFrom-Json $sb.ToString()).result.result.value | ConvertTo-Json -Depth 6
$ws.CloseAsync([System.Net.WebSockets.WebSocketCloseStatus]::NormalClosure, "Done", $cts.Token).Wait()
