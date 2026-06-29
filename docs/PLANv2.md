# WhatsApp Message Logger - WebView2 Plugin Bridge

## Goal
A Rust daemon that starts with WhatsApp Desktop, attaches to its WebView2 debugging endpoint, injects WA-JS plus a small runtime plugin, captures new/edit/revoke message events, stores local history in SQLite, and renders recovery UI directly inside WhatsApp's DOM.

This is the Vencord-inspired path: the UI is not a transparent overlay. It is a runtime plugin that shares WhatsApp's web runtime, CSS variables, event loop, and DOM.

## Locked Decisions
| Decision | Choice |
|---|---|
| Host language | Rust |
| Runtime integration | Chrome DevTools Protocol against WebView2 |
| WhatsApp API surface | WA-JS bundle injected into the renderer |
| Native bridge | `Runtime.addBinding("whatsappLoggerBinding")` |
| UI strategy | Injected DOM/CSS inside WhatsApp, styled as native WhatsApp |
| Storage | SQLCipher-encrypted SQLite for local development |
| Startup | WhatsApp Rewind launcher first, Task Scheduler/shortcut fallback |
| Safety | No WhatsApp file patching, no DLL injection, no WhatsApp DB mutation |

## Current Project Structure
```
whatsapp-logger/
├── Cargo.toml
├── src/
│   ├── main.rs            - tokio entry, logger lifecycle, pruning task
│   ├── scan.rs            - WebView2 target discovery, CDP attach, JS injection, native bridge handlers
│   ├── listener.js        - injected WhatsApp-native plugin UI and WA-JS event listeners
│   ├── wppconnect-wa.js   - WA-JS bundle exposed as window.WPP
│   ├── storage.rs         - SQLite schema, CRUD, history lookup, pruning
│   ├── models.rs          - MessageStatus, BubbleSnapshot, MessageHistory
│   └── config.rs          - CLI flags and data-dir resolution
└── scripts/
    ├── register_task.ps1  - configures WebView2 debugging and startup task
    ├── unregister_task.ps1
    └── reload.ps1
```

## Runtime Flow
1. `register_task.ps1` removes the global `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` debugging flags and writes WhatsApp-only `AdditionalBrowserArguments` values under `HKCU:\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments`.
2. The task starts at user logon and on WhatsApp package activation. Multiple instances are ignored.
3. `main.rs` loads a local `.env` if present, opens `%LOCALAPPDATA%\WhatsAppRewind\messages.db` with SQLCipher, starts the CDP bridge, and runs pruning in the background.
4. `scan.rs` reads WhatsApp's `%LOCALAPPDATA%\Packages\5319275A.WhatsAppDesktop_cv1g1gvanyjgm\LocalCache\EBWebView\DevToolsActivePort`, polls that dynamic CDP endpoint, and keeps fixed port `9222` only as a legacy fallback.
5. Once attached, `scan.rs` registers `whatsappLoggerBinding`, injects `wppconnect-wa.js`, and injects `listener.js` both for future documents and the current page.
6. `listener.js` registers WA-JS listeners:
   - `chat.new_message` -> `new`
   - `chat.msg_edited` -> `edit`
   - `chat.msg_revoke` -> `revoke`
7. Rust persists events to SQLite. For UI reads, the injected plugin calls `get_history`; Rust responds by evaluating the matching JS callback in the page.
8. The plugin decorates edited/deleted message bubbles with a tiny native history chip, a compact popover, and a right-side detail drawer.

## Startup Reliability
The bridge must tolerate WhatsApp and WebView2 startup timing. `scan.rs` now keeps a resilient attach loop:
- Fast early retries while WhatsApp is launching.
- Dynamic CDP port discovery through WhatsApp's `DevToolsActivePort`.
- Clear diagnostics when fixed port `9222` is owned by another WebView2 app such as Windows Widgets.
- WebSocket handshake retries.
- Reconnect after page reloads, debugger target churn, or WebSocket closure.

### 2026-06-27 Port Collision Fix
Root cause: the old global `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222 --remote-allow-origins=*` applied to every WebView2 host. Windows Widgets could start first, own `127.0.0.1:9222`, and expose only `https://windows.msn.com/...`; the logger then never saw WhatsApp and never injected the UI.

Current decision:
- Do not rely on a global fixed WebView2 debugging port.
- Use WhatsApp-only `AdditionalBrowserArguments` with `--remote-debugging-port=0 --remote-allow-origins=*` for `WhatsApp.Root.exe` and the WhatsApp package app id.
- If Windows denies writes under the WebView2 policy registry key, fall back to global `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=0 --remote-allow-origins=*`. This is less scoped but still avoids fixed-port ownership by Widgets.
- Discover the actual port from WhatsApp's `EBWebView\DevToolsActivePort`.
- Treat `9222` as compatibility fallback only and log a specific collision diagnostic when it belongs to Widgets or another WebView2 app.

The preferred startup path is `scripts/start-whatsapp-rewind.ps1`: configure WebView2 debugging, start the logger first, then launch WhatsApp Desktop through its app id. Task Scheduler and Startup shortcut registration point to this launcher so the bridge is ready as WhatsApp starts. The WhatsApp package activation trigger remains a fallback for manual launches.

## UI Principles
- Native WhatsApp feel first: inherit runtime fonts and use WhatsApp dark surfaces.
- Progressive disclosure: message metadata chip -> popover -> drawer.
- No noisy implementation labels in the UI. Avoid database IDs, fake cloud sync, or encryption claims.
- Use SVG icons, 40px header buttons, and compact WhatsApp-like menu spacing.
- Use `MutationObserver` plus debounced decoration instead of heavy constant DOM scans.

## SQLite Schema
```sql
CREATE TABLE IF NOT EXISTS messages (
  id          TEXT PRIMARY KEY,
  chat_id     TEXT NOT NULL,
  sender      TEXT NOT NULL,
  text        TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'live',
  captured_at TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS edit_history (
  id          TEXT PRIMARY KEY,
  message_id  TEXT NOT NULL REFERENCES messages(id),
  version     INTEGER NOT NULL,
  text        TEXT NOT NULL,
  edited_at   TEXT NOT NULL
);
```

## Validation
1. `cargo check` passes.
2. `node --check src/listener.js` passes.
3. Register the task, restart WhatsApp, and confirm logs show the CDP bridge attaching.
4. Send, edit, and delete test messages from a second account.
5. Verify SQLite rows update and the in-chat chip opens the native popover/drawer.

## Known Caveats
- Messages can only be recovered if the logger was running before the edit/delete.
- WebView2 remote debugging must be enabled before WhatsApp starts; after changing registry/env settings, WhatsApp must be fully restarted.
- WhatsApp DOM selectors can change. The injected plugin uses defensive selectors and a fallback scan, but updates may still require adjustment.
- This is runtime injection through CDP, not persistent WhatsApp file patching. It is cleaner and safer than Vencord-style file modification, but depends on the debugger endpoint being available.
