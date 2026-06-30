# Design System: WhatsApp-Native Message History Plugin
**Project ID:** local-whatsapp-history-viewer
**Surface in scope:** In-chat message-history reveal (trigger badge → compact card → ledger drawer). Injected into WhatsApp Desktop's own DOM via WebView2/CDP. Implemented in `whatsapp-logger/src/listener.js`.

## 1. Visual Theme & Atmosphere
The plugin must read as a small **native WhatsApp capability**, not a forensic dashboard. Premium, restrained, professional in density, and reusing WhatsApp's own surfaces, type, and motion. The user notices recovered history **only when they ask** — the trigger is hidden until a changed bubble is hovered.

Guiding model: **Diff-First.** The *current* text is already in the chat bubble, so the plugin's job is to surface only **what changed** (the recovered / previous versions). Never repeat the current text.

## 2. Color Palette & Roles
Tokens resolve to WhatsApp's live CSS variables first, with hard fallbacks.

| Token | Value (fallback) | Role |
|---|---|---|
| `--wl-bg` | `#0b141a` | Drawer / canvas background |
| `--wl-panel` | `#202c33` | Drawer header surface |
| `--wl-surface` | `#233138` | Compact-card surface |
| `--wl-snippet` | `#0f191f` | Hero / ledger-entry inset background |
| `--wl-accent` | `#00a884` | Badge, edit accents, primary action, "synced" |
| `--wl-danger` | `#f15c6d` | Deletion language only |
| `--wl-text` | `#e9edef` | Primary text |
| `--wl-muted` | `#8696a0` | Labels, timestamps, the de-emphasized "Now showing" |
| `--wl-border` | `rgba(134,150,160,0.16)` | Soft separation |

Contrast: primary ≥ 4.5:1, muted ≥ 3:1. Status is never color-only — always backed by an icon + text label.

## 3. Typography
* Inherit WhatsApp's stack; fallback `Segoe UI, Helvetica Neue, Arial, sans-serif`.
* Body / version text 14px / 1.42. Labels 11.5–12.5px (semibold for the active label). Timestamps & counts `tabular-nums`.
* No loud uppercase tracking.

## 4. Spacing & Geometry
* 4px rhythm. Card radius 10px; entry/hero radius 8–9px; chips 999px.
* Compact card width `min(300px, 100vw-24px)`; drawer `min(400px, 38vw)`.
* Collision: the compact card is clamped to the **message area only** — inside `#main`, below its 60px chat header and above the ~64px message-input bar, never over the chat list. It flips above/below the badge based on available space and re-anchors on scroll/resize.

## 5. Components

### 5.1 Trigger Badge — "history mark"
* A teal **circular history-arrow** button, **23px** (≈20% larger than a stock meta glyph), positioned **absolutely to the left of and just outside** the visible message bubble (`right: calc(100% + 6px)` on the compact bubble host, which is set `position: relative`). Absolute ⇒ **no chat reflow**.
* **Always visible on changed bubbles:** edited / deleted history must not require hover discovery. The badge remains pointer-enabled by default; hover/focus/active states only add emphasis.
* Only on **edited / deleted / edited-then-deleted** bubbles. Deleted leans `--wl-danger`; others `--wl-accent`.
* Real `<button>`: `aria-label`, `aria-expanded`, `aria-haspopup="dialog"`, tooltip, focus-visible ring.

### 5.2 Compact Card — "Diff-First"
Anchored to the badge, collision-clamped, opens with a 170ms ease-out pop.
* **Header line:** `Edited · N versions` / `Deleted · N versions` (muted, tabular).
* **One hero block** = the single most useful recovered text — for edited that is the most recent prior (`Before last edit`, or `Original` when it's the only prior); for deleted that is the `Recovered message`. Inset snippet, 3px left accent rail (danger for deleted), text clamped to 6 lines, with an inline **copy** button. The current text is **never** shown here.
* **Footer:** `View full history →` — shown only when there is more than one version (or the single recovered text is long). Single-edit / pure-deletion cards are terminal.

### 5.3 History Drawer — full history (timeline)
Right-side WhatsApp panel (slides in, pushes `#main`). Four stacked regions:

1. **Current-message hero card** — the single anchor. Uppercase caption (`Current message`, or `Deleted message` in danger), the current/last-known text at 15px full contrast, an icon-only **copy**, and a status line (`● Edited · <time>` / `● Deleted · <time>`). Accent left-rail (danger for deleted). The current text appears **only here**.
2. **Version timeline** (`History · N versions`), newest → oldest. A real **dot + connector** metaphor: the top node is the live **Current/Deleted** marker — a **filled** accent (or danger) dot with label + time but **no text** (it lives in the hero, so zero duplication). Each **prior** is a hollow dot + transition label (`Before last edit`, `Earlier edit`, `Original`) + timestamp + a per-version **⋮ overflow menu** (Copy text / Copy with time), with the recovered text below (clamps with `Read more`). The oldest dot reads `Original` (accent). **Connector correctness:** the line is drawn per item *except the last*, so it spans first→last dot exactly and never overruns past `Original`.
3. **Captured-on card** — monitor glyph + `This PC` + `Captured <relative time>`. Honest provenance, distinct from the hero.
4. **Footer note + Learn more** — lock/cloud icon + `Messages are captured and stored locally on this device.` with an inline **Learn more** progressive-disclosure (synced variant: backed-up / E2EE).

* **Hierarchy:** recovered/original text = full contrast; the live Current node is deliberately subordinate (muted label, no body) because it's already in the hero and the chat; labels/timestamps = caption; chrome = tiny.
* **Header:** close × + `Message history` + a data-driven **Local / Synced** chip.

## 6. Motion
Enter 170–180ms `cubic-bezier(0.16,1,0.3,1)`, transform+opacity only; exit faster. Drawer slide 240ms. Copy feedback ≤150ms (`Copied ✓`). Respect `prefers-reduced-motion`.

## 7. Data & Correctness Notes
* **DB is authoritative for text.** The card/drawer use `history.current_text` and `edits[]` from SQLite, never the DOM bubble text — because for **replies** the DOM's first `.selectable-text` is the *quoted* message. DOM text is a last-resort fallback (and takes the *last* selectable-text).
* **ID matching (DM + groups):** the DOM exposes a bubble's **bare MID**; the DB stores the full `_serialized` key (`…_<MID>` for DMs, `…_<MID>_<author>` for groups). Lookup matches the MID as an underscore-bounded segment, so it resolves both — fixing group history (the old "ends-with-MID" match failed on the group author suffix).
* **Cloud/local** is honest and data-driven (`history.cloud_synced`), defaulting to local.

## 8. Decision Log
* **2026-07-01 — Drawer returns to a timeline (refined).** Per user direction, the full-history drawer is rebuilt toward the richer mockup: a distinct **Current-message hero card**, a **dot/connector version timeline** with per-version **⋮** menus, a **Captured-on "This PC"** card, and a **Learn more** footer. The two reasons the flat ledger was adopted are explicitly engineered out: (a) **no text duplication** — the current text shows only in the hero, and the timeline's Current node is a textless marker; (b) **no connector overrun** — the line is drawn per item except the last, so it ends exactly at `Original`. This supersedes the 2026-06-29 flat-ledger decision below.
* **2026-06-29 — Diff-First.** Compact card shows only the recovered/previous text (current is already in the bubble). Kills the duplication seen earlier.
* **2026-06-29 — Badge visible and anchored to real bubble.** Out of the timestamp row to the left, outside the compact visible bubble (absolute, no reflow), 23px, visible by default on changed messages. The host is the inner bubble surface, not the wide WhatsApp `[data-id]` row.
* **2026-06-29 — Public project identity and local encryption.** The project is now initialized as WhatsApp Rewind. Runtime history is stored in a local SQLCipher database opened via `WHATSAPP_REWIND_DB_PASSPHRASE`; current development uses ignored `.env` files only.
* **2026-06-29 — Drawer is a flat ledger.** Dropped the dot/connector timeline (ambiguous, and the line over-ran the last dot) and the standalone "Current message" card; transition labels make version semantics self-evident; capture info demoted to a footer note.
* **2026-06-28 — Cloud-sync chip** kept but subtle and data-driven.

---

# Surface 2: Rewind Settings / Welcome Screen
**Surface in scope:** The full-window **WhatsApp Rewind** settings panel + first-run welcome state, presented as a native-looking WhatsApp sidebar section. Prototype in `rewind-settings-ui/` (`index.html` / `styles.css` / `app.js`), no build step. Pixel-matched to the desktop dark mockup.

## S2.1 Layout
Three columns under a 48px draggable title bar: **left icon rail (72px)** · **Rewind sidebar (456px)** · **content (flex)**. The sidebar holds the panel header (title + extension toggle), search, the menu list, and a privacy footer card. The content area renders the welcome state.

## S2.2 Color & Type
Neutral-dark window to match the mockup, WhatsApp green as the single accent. Tokens live in `:root` of `styles.css`:
`--bg-window #0a0e11` (title/rail/content) · `--bg-panel #0f1419` (sidebar) · `--surface #161e24` (search, chips, cards) · `--divider #1f2a31` · `--green #25d366` (toggle, logo, accents) · `--red #f15c6d` (call badge, Delete row) · `--text #e9edef` · `--text-muted #8696a0` · `--text-dim #667781`. Type: Segoe UI stack; header 17/700, menu title 14.5/600, subtitle 12.5, welcome H1 30/700.

## S2.3 Components
* **Title bar** — WhatsApp logo + name, window min/max/close (close hovers red).
* **Left rail** — 44px rounded icon buttons: chat (active, badge **2**), calls (badge **1**, red), status + channels (green status dot), communities, archive, **settings (active green)**, then media + avatar (online dot) pinned to the bottom.
* **Extension toggle** — 46×25 pill `role="switch"`, green when on, knob slides 21px.
* **Search** — filters the menu rows live (title + subtitle match).
* **Menu rows** — leading icon · stacked title/subtitle · trailing chevron, inset divider between rows, hover wash, green active rail on click. **Delete Extension** uses the danger-red icon. Rows are data-driven (`MENU[]` in `app.js`, keyed by `dataset.id` for future routing).
* **Privacy footer** — green-tinted card: shield + "Your data is private & secure" / "stored locally" + lock.
* **Welcome** — concentric green **glow rings** around a rewind-in-speech-bubble core, H1 + 2-line subtitle, three feature chips (**Capture / Secure / Powerful**) in one row, and a lightbulb hint.

## S2.4 Decision Log
* **2026-06-30 — Built as code, not Figma.** Figma Starter plan caps MCP writes at 6/month and blocked the design-in-Figma path; the screen was implemented directly as a dependency-free HTML/CSS/JS prototype instead, validated by headless-Chrome screenshot against the mockup. Icons are inline SVG (`ICONS` map) so there are no external assets.
