# Handover - WhatsApp Message Logger Plugin Bridge

## Project Goal

A Rust daemon that captures WhatsApp Desktop message events through WebView2/CDP, stores local edit/delete history in SQLite, and injects a premium WhatsApp-native UI directly into the app's DOM. The goal is Vencord-like integration without modifying WhatsApp files, injecting DLLs, or touching WhatsApp's own databases.

## Current Phase

**Runtime plugin bridge:** WA-JS event capture, SQLite persistence, injected WhatsApp-native message history UI, and resilient startup/reconnect.

## Repository Structure

```
C:\Work and Code\WhatsApp-Rewind\
├── design.md                  - current WhatsApp-native plugin design system
├── docs/
│   ├── PLAN.md                - original feasibility/design notes
│   ├── PLANv2.md              - current WebView2 plugin bridge plan
│   └── Inspiration.md         - Vencord-style integration research
├── history-viewer-prototype/  - older standalone prototype
└── whatsapp-logger/
    ├── Cargo.toml
    ├── src/
    │   ├── main.rs            - tokio entry, logging, pruning task
    │   ├── scan.rs            - CDP target discovery, attach/reconnect, JS injection, bridge handlers
    │   ├── listener.js        - injected native WhatsApp UI and WA-JS event listeners
    │   ├── wppconnect-wa.js   - WA-JS bundle
    │   ├── storage.rs         - SQLite persistence and history lookup
    │   ├── models.rs          - shared message/history models
    │   └── config.rs          - CLI flags and data dir
    └── scripts/
        ├── register_task.ps1  - startup task and WebView2 remote debugging setup
        ├── unregister_task.ps1
        └── reload.ps1
```

## Key Design Decisions

| Decision | Choice |
|---|---|
| Integration style | Runtime WebView2 plugin, not overlay |
| Capture mechanism | WA-JS events inside WhatsApp renderer |
| Native bridge | CDP `Runtime.addBinding` |
| UI location | WhatsApp DOM, styled with WhatsApp-native tokens |
| Startup model | WhatsApp Rewind launcher starts logger before WhatsApp; task/shortcut fallback |
| Reconnect model | Persistent attach loop with fast early retries |
| WebView2 debug port | WhatsApp-only dynamic port via `DevToolsActivePort`; fixed `9222` is legacy fallback |
| Storage | SQLCipher-encrypted SQLite in `%LOCALAPPDATA%\WhatsAppRewind` |
| Safety | No WhatsApp file/process mutation, no DLL injection |

## Current Build Status

Verified:
- `cargo check` passes in `whatsapp-logger/`.
- `node --check whatsapp-logger\src\listener.js` passes.

## 2026-06-29 Repository/Folder Decision

The canonical working folder is `C:\Work and Code\WhatsApp-Rewind`. The root Git repository is initialized on `main` with `origin` set to `https://github.com/MayukXT/WhatsApp-Rewind.git`. The old `C:\Work and Code\WhatsAppMessegeHistoryViewer` folder may remain until editor/tool handles release it; do not treat it as canonical.

## What Works

- WebView2 target discovery through WhatsApp's `EBWebView\DevToolsActivePort` dynamic CDP port, with `9222` kept only as a legacy fallback.
- WA-JS and plugin script injection via CDP.
- New/edit/revoke event forwarding into Rust.
- SQLite schema creation and history lookup.
- In-chat chip, compact popover, and right-side drawer rendered inside WhatsApp's DOM.
- Startup task now has both logon and WhatsApp package activation triggers.
- CDP bridge reconnects after late startup, page reload, or WebSocket closure.

## Remaining Runtime Validation

1. Re-run `whatsapp-logger\scripts\register_task.ps1` after building the desired debug/release binary.
2. Launch WhatsApp through `whatsapp-logger\scripts\start-whatsapp-rewind.ps1 -RestartWhatsApp`.
3. Confirm `%LOCALAPPDATA%\WhatsAppRewind\whatsapp-rewind.log` shows the CDP bridge attaching.
4. Send/edit/delete messages from the second test account.
5. Confirm changed bubbles show the small local-history chip and that popover/drawer content matches SQLite history.

## Known Caveats

- The logger only recovers messages captured before they were edited or deleted.
- The WebView2 debugging endpoint must be available before the bridge can attach.
- Do not restore global `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222`; Windows Widgets/Search/Copilot can take that port before WhatsApp and block injection.
- WhatsApp DOM class names can change; `listener.js` uses defensive selectors plus a fallback scan, but future WhatsApp UI updates may require selector tuning.
- The older `history-viewer-prototype/` is no longer the primary UI path; the real UI lives in `whatsapp-logger/src/listener.js`.

## 2026-06-27 Debugging Decision

Root cause of "WhatsApp starts but no history/info buttons": the global WebView2 env var put all WebView2 hosts on fixed port `9222`. Windows Widgets sometimes owned that port first, so `http://127.0.0.1:9222/json/list` showed a Widgets page instead of WhatsApp.

Fix: remove the global fixed-port debugging env var, prefer WhatsApp-only `AdditionalBrowserArguments` under `HKCU:\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments`, use `--remote-debugging-port=0`, and let `scan.rs` discover the real WhatsApp port from `%LOCALAPPDATA%\Packages\5319275A.WhatsAppDesktop_cv1g1gvanyjgm\LocalCache\EBWebView\DevToolsActivePort`.

Observed machine constraint: this profile currently denies writes to the WebView2 policy registry key and denies updating the Task Scheduler task. The script therefore falls back to global dynamic `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=0 --remote-allow-origins=*` plus the per-user Startup shortcut. This is less scoped but avoids the broken fixed `9222` collision.

## 2026-07-01 Windowless Autostart + Self-Contained Binary

Superseded the launcher approach. The previous design started the logger via a
Startup shortcut that ran `powershell.exe -File start-whatsapp-rewind.ps1`, which
(a) flashed a PowerShell console window and (b) force-launched/restarted WhatsApp,
coupling logger startup to opening WhatsApp. It also pointed at a non-existent
`target\debug\whatsapp-rewind.exe`, and a stray console-subsystem `whatsapp-logger.exe`
was the actual "terminal" the user saw.

New model:
- The logger runs **silently in the background** from sign-in and attaches to
  WhatsApp whenever it opens — at logon **or** on manual WhatsApp launch. It never
  launches/restarts WhatsApp.
- Autostart launches the **release exe directly** (it is `windows_subsystem = "windows"`,
  so zero console). `register_task.ps1` prefers a hidden Scheduled Task (LogonTrigger +
  WhatsApp-launch EventTrigger + RestartOnFailure), falling back to a per-user Startup
  shortcut that also points straight at the exe. No `powershell.exe` in the autostart path.
- WhatsApp's CDP port is exposed via the **WhatsApp-scoped WebView2 policy registry**
  (`HKCU\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments`, which
  is writable on this profile), with the global `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS`
  env var kept only as a fallback. `--remote-debugging-port=0` (dynamic) avoids fixed-port
  collisions; `scan.rs` discovers WhatsApp's own `DevToolsActivePort`.
- `scan.rs` now embeds `wppconnect-wa.js` via `include_str!` (like `listener.js`), so the
  binary is fully self-contained — no source tree needed at runtime. NOTE: the autostart
  task/shortcut store an **absolute exe path**, so re-run `register_task.ps1` after any
  folder move/rename. Editing `listener.js`/`wppconnect-wa.js` requires `cargo build --release`.

One-time user step after install: quit WhatsApp from the tray and reopen it so its
WebView2 picks up the scoped registry args.

## User Safety Rules

- Never modify WhatsApp files or WhatsApp databases.
- Never inject DLLs or patch the WhatsApp process.
- Never view or store media files.
- Ask before touching real chat content during manual validation.
