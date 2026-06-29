function Get-Base { $f = Join-Path $env:LOCALAPPDATA "Packages\5319275A.WhatsAppDesktop_cv1g1gvanyjgm\LocalCache\EBWebView\DevToolsActivePort"; if (Test-Path $f) { $p = (Get-Content $f -TotalCount 1).Trim(); if ($p) { return "http://127.0.0.1:$p" } }; return "http://127.0.0.1:9222" }
$response = Invoke-RestMethod -Uri "$(Get-Base)/json/list"
$t = $response | Where-Object { $_.type -eq 'page' -and ($_.title -like '*WhatsApp*' -or $_.url -like '*web.whatsapp.com*') }
if (-not $t) { $t = $response | Where-Object { $_.type -eq 'page' } | Select-Object -First 1 }
$ws = New-Object System.Net.WebSockets.ClientWebSocket
$cts = New-Object System.Threading.CancellationTokenSource
$ws.ConnectAsync((New-Object System.Uri($t.webSocketDebuggerUrl)), $cts.Token).Wait()

$expr = @"
(function () {
    function rect(el) {
        const r = el.getBoundingClientRect();
        return {
            left: Math.round(r.left),
            top: Math.round(r.top),
            right: Math.round(r.right),
            bottom: Math.round(r.bottom),
            w: Math.round(r.width),
            h: Math.round(r.height)
        };
    }

    function isChangedBubble(bubble) {
        const text = bubble.textContent || "";
        if (text.includes("This message was deleted")) return true;
        return Array.prototype.some.call(
            bubble.querySelectorAll("span"),
            (span) => (span.textContent || "").trim() === "Edited"
        );
    }

    function visibleBubbleSurface(bubble) {
        const row = bubble.getBoundingClientRect();
        const candidates = Array.prototype.slice.call(bubble.querySelectorAll("div, span"))
            .map((el) => ({ el, r: el.getBoundingClientRect() }))
            .filter(({ r }) => (
                r.width >= 44 &&
                r.height >= 24 &&
                r.width < row.width - 80 &&
                r.left >= row.left &&
                r.right <= row.right
            ))
            .sort((a, b) => (b.r.width * b.r.height) - (a.r.width * a.r.height));
        return candidates[0]?.el || bubble;
    }

    const changed = Array.prototype.slice.call(document.querySelectorAll("#main [data-id]"))
        .filter(isChangedBubble)
        .slice(0, 8);

    return changed.map((bubble) => {
        const badge = bubble.querySelector(".whatsapp-logger-badge-btn");
        const surface = visibleBubbleSurface(bubble);
        const surfaceRect = rect(surface);
        if (!badge) {
            return {
                messageId: bubble.getAttribute("data-id"),
                hasBadge: false,
                visualBubble: surfaceRect,
                visibleByDefault: false,
                leftOfVisualBubble: false,
                hitTestVisible: false
            };
        }

        const badgeRect = rect(badge);
        const cs = getComputedStyle(badge);
        const centerX = Math.round((badgeRect.left + badgeRect.right) / 2);
        const centerY = Math.round((badgeRect.top + badgeRect.bottom) / 2);
        const hit = document.elementFromPoint(centerX, centerY);

        return {
            messageId: bubble.getAttribute("data-id"),
            hasBadge: true,
            badge: badgeRect,
            visualBubble: surfaceRect,
            opacity: cs.opacity,
            pointerEvents: cs.pointerEvents,
            visibleByDefault: Number(cs.opacity) >= 0.85 && cs.pointerEvents !== "none" && badgeRect.w > 0 && badgeRect.h > 0,
            leftOfVisualBubble: badgeRect.right <= surfaceRect.left - 2,
            hitTestVisible: hit === badge || badge.contains(hit),
            bubblePosition: getComputedStyle(bubble).position,
            badgeParentIsVisualHost: badge.parentElement === surface || badge.parentElement?.hasAttribute("data-whatsapp-logger-badge-host")
        };
    });
})()
"@
$payload = @{ id = 1; method = "Runtime.evaluate"; params = @{ expression = $expr; returnByValue = $true } } | ConvertTo-Json -Depth 5
$bytes = [System.Text.Encoding]::UTF8.GetBytes($payload)
$ws.SendAsync([System.ArraySegment[byte]]::new($bytes), [System.Net.WebSockets.WebSocketMessageType]::Text, $true, $cts.Token).Wait()
$sb = New-Object System.Text.StringBuilder
do { $buf = New-Object Byte[] 65536; $r = $ws.ReceiveAsync([System.ArraySegment[byte]]::new($buf), $cts.Token); $r.Wait(); [void]$sb.Append([System.Text.Encoding]::UTF8.GetString($buf, 0, $r.Result.Count)) } while (-not $r.Result.EndOfMessage)
$results = (ConvertFrom-Json $sb.ToString()).result.result.value
$results | ConvertTo-Json -Depth 6

if (-not $results -or $results.Count -eq 0) {
    Write-Error "No changed bubbles found on screen, cannot verify badge position."
    exit 1
}

$failures = @($results | Where-Object {
    -not $_.hasBadge -or
    -not $_.visibleByDefault -or
    -not $_.leftOfVisualBubble -or
    -not $_.hitTestVisible
})

if ($failures.Count -gt 0) {
    Write-Error "$($failures.Count) changed-message badge(s) are missing, hidden, clipped, or not left of the visible bubble."
    exit 1
}

$ws.CloseAsync([System.Net.WebSockets.WebSocketCloseStatus]::NormalClosure, "Done", $cts.Token).Wait()
