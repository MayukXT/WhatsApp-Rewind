function Get-Base { $f = Join-Path $env:LOCALAPPDATA "Packages\5319275A.WhatsAppDesktop_cv1g1gvanyjgm\LocalCache\EBWebView\DevToolsActivePort"; if (Test-Path $f) { $p = (Get-Content $f -TotalCount 1).Trim(); if ($p) { return "http://127.0.0.1:$p" } }; return "http://127.0.0.1:9222" }
$response = Invoke-RestMethod -Uri "$(Get-Base)/json/list"
$t = $response | Where-Object { $_.type -eq 'page' -and ($_.title -like '*WhatsApp*' -or $_.url -like '*web.whatsapp.com*') }
if (-not $t) { $t = $response | Where-Object { $_.type -eq 'page' } | Select-Object -First 1 }
$ws = New-Object System.Net.WebSockets.ClientWebSocket
$cts = New-Object System.Threading.CancellationTokenSource
$ws.ConnectAsync((New-Object System.Uri($t.webSocketDebuggerUrl)), $cts.Token).Wait()

$expr = @"
(function () {
    const r = {
        styleEl: !!document.getElementById('whatsapp-logger-styles'),
        plugin: !!window.__whatsappLoggerPlugin,
        badges: document.querySelectorAll('.whatsapp-logger-badge-btn').length,
        decorated: document.querySelectorAll('[data-whatsapp-logger-decorated]').length
    };
    // how many changed bubbles are on screen right now
    const ids = Array.prototype.slice.call(document.querySelectorAll('#main [data-id]'));
    let changed = 0;
    for (const b of ids) {
        const tx = b.textContent || '';
        if (tx.indexOf('This message was deleted') !== -1 ||
            Array.prototype.some.call(b.querySelectorAll('span'), s => (s.textContent || '').trim() === 'Edited')) changed++;
    }
    r.totalBubbles = ids.length;
    r.changedBubbles = changed;

    // inspect first few badges: computed opacity + geometry + parent
    const sample = [];
    Array.prototype.slice.call(document.querySelectorAll('.whatsapp-logger-badge-btn')).slice(0, 4).forEach(b => {
        const cs = getComputedStyle(b);
        const rect = b.getBoundingClientRect();
        const parent = b.parentElement;
        sample.push({
            opacity: cs.opacity,
            display: cs.display,
            position: cs.position,
            rect: { left: Math.round(rect.left), top: Math.round(rect.top), w: Math.round(rect.width), h: Math.round(rect.height) },
            parentHasDataId: parent ? parent.hasAttribute('data-id') : null,
            parentPos: parent ? getComputedStyle(parent).position : null,
            parentRect: parent ? (function(){const pr=parent.getBoundingClientRect();return {left:Math.round(pr.left),top:Math.round(pr.top),w:Math.round(pr.width),h:Math.round(pr.height)};})() : null
        });
    });
    r.sample = sample;

    // does the hover selector exist in our stylesheet?
    let hoverRuleFound = false;
    const st = document.getElementById('whatsapp-logger-styles');
    if (st && st.sheet) {
        try { for (const rule of st.sheet.cssRules) { if ((rule.selectorText||'').indexOf(':hover') !== -1 && (rule.selectorText||'').indexOf('badge') !== -1) { hoverRuleFound = true; break; } } } catch(e){ r.cssErr = String(e); }
    }
    r.hoverRuleFound = hoverRuleFound;
    return r;
})()
"@
$payload = @{ id = 1; method = "Runtime.evaluate"; params = @{ expression = $expr; returnByValue = $true } } | ConvertTo-Json -Depth 5
$bytes = [System.Text.Encoding]::UTF8.GetBytes($payload)
$ws.SendAsync([System.ArraySegment[byte]]::new($bytes), [System.Net.WebSockets.WebSocketMessageType]::Text, $true, $cts.Token).Wait()
$sb = New-Object System.Text.StringBuilder
do { $buf = New-Object Byte[] 65536; $res = $ws.ReceiveAsync([System.ArraySegment[byte]]::new($buf), $cts.Token); $res.Wait(); [void]$sb.Append([System.Text.Encoding]::UTF8.GetString($buf, 0, $res.Result.Count)) } while (-not $res.Result.EndOfMessage)
(ConvertFrom-Json $sb.ToString()).result.result.value | ConvertTo-Json -Depth 7
$ws.CloseAsync([System.Net.WebSockets.WebSocketCloseStatus]::NormalClosure, "Done", $cts.Token).Wait()
