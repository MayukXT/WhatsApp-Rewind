# WhatsApp Rewind

WhatsApp Rewind is an under-development Windows tool for locally capturing WhatsApp Desktop message edit/delete history and rendering that history back inside the WhatsApp UI.

This project is not ready for production use. APIs, storage format, startup behavior, and setup flow may change without migration guarantees.

## Current Status

- Runtime bridge: Rust daemon attaches to WhatsApp Desktop's WebView2 instance through Chrome DevTools Protocol.
- UI: injected JavaScript decorates edited/deleted WhatsApp bubbles with a local history control, compact card, and drawer.
- Storage: local SQLCipher-encrypted SQLite database.
- Startup: launcher script starts WhatsApp Rewind first, then starts WhatsApp Desktop.

## Safety Model

WhatsApp Rewind currently:

- does not modify WhatsApp files,
- does not patch WhatsApp binaries,
- does not inject DLLs,
- does not write to WhatsApp's own databases,
- stores captured message history locally only.

## Development Setup

Requirements:

- Windows with WhatsApp Desktop installed.
- Rust stable toolchain.
- Strawberry Perl on Windows for the vendored SQLCipher/OpenSSL build.

Local passphrase setup:

```powershell
Copy-Item .env.example .env
Copy-Item .env.example whatsapp-logger\.env
```

For the current private dev build, put the temporary local passphrase in `.env`. Do not commit `.env`; it is intentionally ignored. Public examples use a placeholder.

Build and test:

```powershell
cd whatsapp-logger
cargo test
cargo build --release
node --check src\listener.js
```

Register launcher/startup integration:

```powershell
cd whatsapp-logger
.\scripts\register_task.ps1
```

Launch WhatsApp through Rewind:

```powershell
.\scripts\start-whatsapp-rewind.ps1 -RestartWhatsApp
```

## Repository

Git remote:

```text
https://github.com/MayukXT/WhatsApp-Rewind.git
```

Keep this repository public-safe: no real `.env`, databases, logs, local Graphify output, build artifacts, or agent caches.
