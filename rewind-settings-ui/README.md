# WhatsApp Rewind — Settings / Welcome UI

Self-contained prototype of the **WhatsApp Rewind** settings panel + welcome
state, matching the desktop dark mockup pixel-for-pixel. No build step.

## Run

Open `index.html` directly in a browser, or serve the folder:

```bash
# any static server works, e.g.
npx serve rewind-settings-ui
```

A 1693×900 viewport reproduces the reference exactly; the layout also flexes
down to smaller windows.

## Files

| File         | Purpose                                                        |
|--------------|----------------------------------------------------------------|
| `index.html` | Static window chrome (title bar, sidebar shell, welcome copy). |
| `styles.css` | All styling + design tokens (`:root` CSS variables).           |
| `app.js`     | Inline SVG icon set; renders rail / menu / feature chips from data; wires the on/off toggle and live menu search. |

## Structure

- **Title bar** — WhatsApp logo + window controls.
- **Left rail** — chat (badge 2), calls (badge 1), status, channels,
  communities, archive, **settings (active, green)**, media, avatar.
- **Sidebar** — `WhatsApp Rewind` header + extension toggle, search,
  7 menu rows (Home, Connections, All Captured Msgs, Passkey, Import/Export,
  Delete Extension, About), privacy footer card.
- **Content** — glowing rewind logo, welcome heading + subtitle,
  Capture / Secure / Powerful feature chips, sidebar hint.

## Interactions (JS)

- Extension toggle flips on/off (`role="switch"`, `aria-checked`).
- Search box live-filters the menu rows.
- Menu rows show an active (green) selection state on click.

Icons are inline SVG (`ICONS` map in `app.js`) so the prototype has zero
external dependencies. To wire a row to real content, branch on
`row.dataset.id` inside the menu click handler.
