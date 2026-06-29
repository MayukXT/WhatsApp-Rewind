# User Query:

##  Making a WhatsApp Client -- (Whatever you call it)

Can we make a simple program/script that can do these things in the WhatsApp Client App, desktop Win 11!

## Core: What should it do:

* If a person sends a msg then deletes it then there will be a dropdown "Show Deleted Message" and the msg will appear on the msg bubble.
* If a person sends a msg then edits it then there will be a dropdown "Show Edit history" and the msg will appear on the msg bubble.
* Or both; Was edited and deleted. button name: "Show Deleted Message and Edit History" (or similar and better name) 

## Features/Constrains: 

* The tool should start with the WhatsApp Client and always the fastest way possible log all the messages in disk. 
* Have good fallbacks, history retention.
* On disk-encryption. It asks of a master passkey for encrypting all the messages stored . (compulsory)
* Should be able to log messages of different, chats and groups. Archived, Locked. Simultaneously. Instant. Secured. Fallbacks. Handling crash. Data Retention, etc.  
* Protection and checks for mistakenly editing, deleting or altering other messages,  crashing client, etc. 
* When I reopen the WhatsApp client and try to see the edit history or deleted messages I can see that indefinitely (ofc provided I have that data, my client and the tool was running in the PC before the user deleted/edited the msg)
* A way to backup the edit/deleted log database to a cloud provider. (E2EE) (Google Drive or Offline Backup (for the first version only this)) 

## Possible Optimizations:

1. Storage: 

* WhatsApp edit time allowed is like 15 mins...  WhatsApp delete time is like 48 hours (2 days)! 
* We can just delete non-edited (>20 mins) and non-deleted (>49 hours) messages.

## Query:

Else I can't think of. is it possible technically? rust or c++? Difficulty out of 10? Will it be able to alter the msg content in the WhatsApp client in the chat box and msg bubble (in memory, not the actual WhatsApp's database) for the user to view, place the new `buttons`?

---

# Agent Response

This is a genuinely fascinating systems problem. Short answer: **yes, technically feasible**, no process injection needed, and the design you've described maps cleanly onto a well-understood Windows architecture. Here's the full technical breakdown.Tap any box to drill into that specific subsystem. Here's the full technical breakdown.

---

## How the capture layer actually works

The primary approach is **Windows UI Automation** (`IUIAutomation`, `IUIAutomationElement`) — Microsoft's official accessibility API. No process injection, no hacks. You walk the accessibility tree: `WhatsApp Window → Chat Panel → Message List → Message Bubble → Text Node`. You subscribe to two event types:

`StructureChangedEvent` — fires when elements appear or disappear. When a message bubble vanishes → deletion detected. `PropertyChangedEvent` — fires when element properties change. When a bubble's `NameProperty` (its text content) mutates → edit detected.

The FS watcher (`ReadDirectoryChangesW`) watching WhatsApp's local data directory (`%LocalAppData%\Packages\5319275A.WhatsAppDesktop_*`) is a secondary signal — when any file changes, you trigger a full UIA re-scan. This catches cases where the UIA event arrived late or was missed.

**The critical caveat**: you can only capture messages your tool witnessed arrive. If WhatsApp was closed or the tool wasn't running when a message landed, there's nothing to recover. This is inherent to the approach.

---

## Message identity and the diff engine

WhatsApp's UIA elements likely won't have stable AutomationIDs. The solution: build a synthetic ID from `hash(sender_name + timestamp_text + first_20_chars)`. This is stable across scrolls and re-renders.

The engine maintains a map in memory: `msg_id → {text, status, captured_at}`. On every event (or a 500ms poll while the window is focused), it scans visible bubbles:

- New ID? → insert into map and SQLite with `status='live'`
- ID exists, text changed? → log an edit event, bump `status='edited'`
- ID previously seen but now absent from tree? → log deletion, set `status='deleted'`

For the storage pruning you suggested: a background job runs hourly, deletes all `status='live'` rows older than 49 hours, and all `status='edited'` rows older than 20 minutes (if they were never subsequently deleted). Rows with `status='deleted'` or `status='edited_then_deleted'` are kept indefinitely.

---

## Encrypted storage schema

```sql
CREATE TABLE messages (
  id          TEXT PRIMARY KEY,
  chat_id     TEXT NOT NULL,
  sender      TEXT NOT NULL,
  original    TEXT NOT NULL,
  status      TEXT DEFAULT 'live',  -- live | edited | deleted
  captured_at DATETIME
);

CREATE TABLE edit_history (
  id          TEXT PRIMARY KEY,
  message_id  TEXT REFERENCES messages(id),
  version     INTEGER,
  text        TEXT NOT NULL,
  edited_at   DATETIME
);
```

**Encryption**: at first launch the tool prompts for a master passphrase → Argon2id (t=3, m=65536, p=4) → 32-byte key → handed to SQLCipher which encrypts the entire DB with AES-256. The key never touches disk. On subsequent launches the user re-enters the passphrase to re-derive the key. If they get it wrong, the DB is unreadable.

---

## The overlay: the hardest part

This is what makes the whole thing feel like a real product. The plan is a `WS_EX_LAYERED | WS_EX_TRANSPARENT` Win32 window held at `HWND_TOPMOST`. When in passthrough mode, clicks fall through to WhatsApp beneath it.

Every 100ms (or on a `WinEventHook` for window move/resize), the overlay:
1. Calls `GetWindowRect` on the WhatsApp HWND to sync position
2. Walks the UIA tree for bubbles with `status='edited'` or `status='deleted'` in your DB
3. Gets each bubble's `BoundingRectangleProperty` → absolute screen coords
4. Draws a small "↩ View original" pill button at the top-right of that bubble's bounding rect

On mouse hover over a pill region → toggle off `WS_EX_TRANSPARENT` so the overlay receives the click → show a popup card with the original text / edit history → toggle back to transparent after dismissal.

The scroll sync is the painful subproblem. The UIA bounding rects update automatically as the user scrolls (they reflect the current screen position of each element), so if you re-query them on each paint cycle the buttons stay correctly positioned. But you need to efficiently handle ~50 visible bubbles at a time without lag.

---

## Language recommendation

**Rust with `windows-rs`** is the right answer for the full project:
- `windows::Win32::UI::Accessibility::*` covers all of IUIAutomation
- `windows::Win32::Foundation::*` for HWND manipulation and overlay
- `rusqlite` + `libsqlcipher` for the encrypted DB
- `argon2` crate for key derivation
- `tokio` for the async event loop
- Memory-safe, no GC pauses, excellent for a long-running background service

**C# (.NET 8)** is the right answer for an MVP:
- `System.Windows.Automation` wraps IUIAutomation — complete, no native interop needed
- `System.IO.FileSystemWatcher` is the FS watcher done
- WPF `Window` with `AllowsTransparency="True"` is a working overlay in ~50 lines
- `Microsoft.Data.Sqlite` with `SQLitePCL.raw` can be wired to SQLCipher

**C++** gives you the most direct Win32 access but adds manual memory management overhead for what is fundamentally a data-management application. Only use it if you also need to implement DLL injection (see below), which you probably don't want.

The practical path: **build the MVP in C#** to prove correctness quickly, then rewrite the daemon in Rust when performance/reliability matters.

---

## Difficulty breakdown

| Component | Difficulty |
|---|---|
| SQLCipher + Argon2id storage | 4/10 |
| UI Automation event subscription | 5/10 |
| Message snapshot + diff engine | 5/10 |
| Crash recovery (WAL journaling, atomic writes) | 5/10 |
| E2EE backup (AES-GCM file export) | 6/10 |
| Reliable edit/delete detection | 6/10 |
| Win32 transparent overlay window | 7/10 |
| Archived and locked chat monitoring | 7/10 |
| Overlay button positioning + scroll sync | 8/10 |
| **MVP overall** | **7.5/10** |

The scroll sync problem is where most projects get stuck. The UIA bounding rect queries are synchronous and can be slow if you query all 50 visible elements naively. Profiling and batching those calls is real work.

---

## On "altering the message content in the WhatsApp client in memory"

You asked if the tool could visually modify what appears inside WhatsApp's actual message bubbles — changing the text in the bubble itself, not as an overlay. Technically possible via **DLL injection**: inject a DLL into WhatsApp's process, hook its rendering layer (either Chromium IPC if it's still Electron-based, or their native renderer if it's the new app), patch the DOM/render tree to replace text nodes.

This is 9/10 difficulty, fragile across every WhatsApp update, and likely to conflict with any integrity checking Meta has added. More importantly, **you don't need it** — the transparent overlay approach is visually indistinguishable from a user's perspective. The button appears over the bubble, the popup shows the content, nothing looks "injected." Strongly recommend the overlay route.

---

## The locked/archived chat problem

Archived chats: you'd need to periodically navigate to the archive (via UIA `InvokePattern` on the archive button), scan for new messages there, then navigate back. Doable but requires careful automation so you don't visibly hijack the user's UI mid-conversation.

Locked chats (behind fingerprint/PIN): the UIA tree below the lock screen won't expose message content. The tool would need to detect the lock UI and prompt the user to unlock manually, then immediately re-scan before re-locking. This is the one genuinely hard UX problem with no clean technical solution.

For a first version, archived chats are achievable. Locked chats should probably be out of scope initially — document it as a known limitation.