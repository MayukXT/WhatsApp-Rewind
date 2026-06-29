(function () {
    const PLUGIN = "__whatsappLoggerPlugin";
    const STYLE_ID = "whatsapp-logger-styles";
    const DRAWER_ID = "whatsapp-logger-drawer";
    const SIDEBAR_ID = "whatsapp-logger-btn";
    const PANEL_ID = "whatsapp-logger-panel";
    const SCAN_DEBOUNCE_MS = 120;
    const HISTORY_TTL_MS = 20_000;
    const COPY_FEEDBACK_MS = 1500;
    const READMORE_CHARS = 200;
    const LONG_HERO_CHARS = 160; // a single recovered text longer than this earns a "View full history"

    if (window[PLUGIN]?.dispose) {
        window[PLUGIN].dispose();
    }

    const state = {
        observer: null,
        scanTimer: 0,
        activeCard: null, // { element, badge, context, history }
        repositionRaf: 0,
        historyCache: new Map(),
        disposers: [],
        wppHandlers: [],
    };
    window[PLUGIN] = state;

    /* =========================================================================
       Native bridge + WA-JS event hooks (transport layer — unchanged)
       ========================================================================= */

    function safeBinding(payload) {
        if (typeof window.whatsappLoggerBinding !== "function") return false;
        try {
            window.whatsappLoggerBinding(JSON.stringify(payload));
            return true;
        } catch (error) {
            console.warn("[WhatsApp Logger] native bridge unavailable", error);
            return false;
        }
    }

    function serialized(value) {
        return value?._serialized || value?.serialized || value || "";
    }

    function registerWppListeners() {
        if (!window.WPP?.on) {
            window.setTimeout(registerWppListeners, 250);
            return;
        }

        for (const [eventName, handler] of state.wppHandlers) {
            try {
                window.WPP.off?.(eventName, handler);
            } catch (_) {}
        }
        state.wppHandlers = [];

        const bind = (eventName, handler) => {
            window.WPP.on(eventName, handler);
            state.wppHandlers.push([eventName, handler]);
        };

        bind("chat.new_message", (msg) => {
            safeBinding({
                event: "new",
                id: serialized(msg?.id),
                chatId: serialized(msg?.id?.remote),
                sender: serialized(msg?.from),
                body: msg?.body || "",
                t: msg?.t || 0,
            });
        });

        bind("chat.msg_edited", (data) => {
            const msg = data?.msg || data;
            safeBinding({
                event: "edit",
                id: serialized(data?.id || msg?.id),
                chatId: serialized(data?.chat || msg?.id?.remote),
                sender: serialized(msg?.from),
                body: msg?.body || "",
                t: msg?.t || 0,
            });
        });

        bind("chat.msg_revoke", (data) => {
            safeBinding({
                event: "revoke",
                id: serialized(data?.refId || data?.id),
                chatId: serialized(data?.from || data?.chat),
            });
        });

        console.info("[WhatsApp Logger] WhatsApp event hooks ready");
    }

    window.whatsappLoggerBindingCallbacks = window.whatsappLoggerBindingCallbacks || new Map();

    function queryMessageHistory(messageId) {
        const cached = state.historyCache.get(messageId);
        if (cached && Date.now() - cached.at < HISTORY_TTL_MS) {
            return Promise.resolve(cached.value);
        }

        return new Promise((resolve, reject) => {
            const requestId = `wl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
            const timeout = window.setTimeout(() => {
                window.whatsappLoggerBindingCallbacks.delete(requestId);
                reject(new Error("Message history request timed out"));
            }, 4000);

            window.whatsappLoggerBindingCallbacks.set(requestId, {
                resolve: (value) => {
                    window.clearTimeout(timeout);
                    state.historyCache.set(messageId, { at: Date.now(), value });
                    resolve(value);
                },
                reject: (error) => {
                    window.clearTimeout(timeout);
                    reject(error);
                },
            });

            if (!safeBinding({ event: "get_history", requestId, messageId })) {
                window.clearTimeout(timeout);
                window.whatsappLoggerBindingCallbacks.delete(requestId);
                reject(new Error("Native bridge is not connected"));
            }
        });
    }

    /* =========================================================================
       Formatting helpers
       ========================================================================= */

    function formatTimeShort(value) {
        if (!value) return "";
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return String(value);
        return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).toLowerCase();
    }

    function formatStampAt(value) {
        if (!value) return "";
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return String(value);
        const time = formatTimeShort(value);
        const now = new Date();
        if (date.toDateString() === now.toDateString()) return `today at ${time}`;
        const yesterday = new Date(now);
        yesterday.setDate(now.getDate() - 1);
        if (date.toDateString() === yesterday.toDateString()) return `yesterday at ${time}`;
        const day = date.toLocaleDateString([], { day: "numeric", month: "short" });
        return `${day} at ${time}`;
    }

    function iconPath(kind) {
        switch (kind) {
            case "history":
                return "M13 3a9 9 0 0 0-9 9H1l3.89 3.89.07.14L9 12H6a7 7 0 1 1 2.05 4.95l-1.42 1.42A9 9 0 1 0 13 3Zm-1 5v5l4.25 2.52.75-1.23-3.5-2.08V8H12Z";
            case "trash":
                return "M9 3h6l1 2h4v2H4V5h4l1-2Zm-3 6h12l-1 11a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L6 9Z";
            case "copy":
                return "M16 1H6a2 2 0 0 0-2 2v12h2V3h10V1Zm3 4H10a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2Zm0 16h-9V7h9v14Z";
            case "check":
                return "M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41L9 16.17Z";
            case "lock":
                return "M12 1a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2h-1V6a5 5 0 0 0-5-5Zm3 8H9V6a3 3 0 0 1 6 0v3Z";
            case "cloud":
                return "M19.35 10.04A7.49 7.49 0 0 0 12 4C9.11 4 6.6 5.64 5.35 8.04A6 6 0 0 0 6 20h13a5 5 0 0 0 .35-9.96ZM19 18H6a4 4 0 0 1-.4-7.98l1.02-.1.48-.91A5.49 5.49 0 0 1 12 6a5.49 5.49 0 0 1 5.4 4.5l.3 1.5h1.3a3 3 0 0 1 0 6Z";
            case "chevron-right":
                return "M9.29 6.71 13.59 11l-4.3 4.29 1.42 1.42L16.41 11l-5.7-5.71-1.42 1.42Z";
            case "close":
                return "M18.3 5.7 12 12l6.3 6.3-1.4 1.4-6.3-6.3-6.3 6.3-1.4-1.4L9.2 12 2.9 5.7l1.4-1.4 6.3 6.3 6.3-6.3 1.4 1.4Z";
            case "panel":
                return "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm0 2v12h6V6H5Zm8 0v12h6V6h-6Z";
            default:
                return "";
        }
    }

    function svg(kind, size = 14) {
        return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path fill="currentColor" d="${iconPath(kind)}"/></svg>`;
    }

    function escapeHtml(value) {
        return String(value || "").replace(/[&<>"']/g, (c) => (
            { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
        ));
    }

    /* =========================================================================
       Styles
       ========================================================================= */

    function injectStyles() {
        if (document.getElementById(STYLE_ID)) return;

        const style = document.createElement("style");
        style.id = STYLE_ID;
        style.textContent = `
            :root {
                --wl-bg: var(--intro-background, #0b141a);
                --wl-panel: var(--panel-header-background, #202c33);
                --wl-card: #1a242c;
                --wl-surface: var(--dropdown-background, #233138);
                --wl-snippet: #0f191f;
                --wl-border: rgba(134, 150, 160, 0.16);
                --wl-text: var(--primary, #e9edef);
                --wl-muted: var(--secondary, #8696a0);
                --wl-accent: var(--teal, #00a884);
                --wl-danger: #f15c6d;
                --wl-radius: 10px;
                --wl-ease-out: cubic-bezier(0.16, 1, 0.3, 1);
            }

            /* ---- Trigger badge: visible, left & outside the message bubble ---- */
            [data-whatsapp-logger-badge-host="true"] {
                overflow: visible !important;
            }

            .whatsapp-logger-badge-btn {
                position: absolute;
                top: 50%;
                right: calc(100% + 6px);
                transform: translateY(-50%);
                width: 23px;
                height: 23px;
                padding: 0;
                border: 0;
                border-radius: 999px;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                color: #fff;
                background: var(--wl-accent);
                box-shadow: 0 2px 6px rgba(0, 0, 0, 0.35);
                cursor: pointer;
                opacity: 1;
                pointer-events: auto;
                z-index: 50;
                transition: opacity 130ms var(--wl-ease-out), transform 120ms var(--wl-ease-out), background-color 130ms var(--wl-ease-out);
            }
            /* bridge: widen the hit area toward the bubble so hover travel never drops */
            .whatsapp-logger-badge-btn::after { content: ""; position: absolute; top: -6px; bottom: -6px; left: -6px; right: -10px; }
            [data-id]:hover > .whatsapp-logger-badge-btn,
            .whatsapp-logger-badge-btn:hover,
            .whatsapp-logger-badge-btn:focus-visible,
            .whatsapp-logger-badge-btn.active {
                opacity: 1;
                pointer-events: auto;
            }
            .whatsapp-logger-badge-btn.deleted { background: var(--wl-danger); }
            .whatsapp-logger-badge-btn:hover,
            .whatsapp-logger-badge-btn.active { transform: translateY(-50%) scale(1.06); }
            .whatsapp-logger-badge-btn:focus-visible {
                outline: none;
                box-shadow: 0 0 0 2px var(--wl-bg), 0 0 0 4px var(--wl-accent);
            }

            /* ---- Compact "Diff-First" card --------------------------------- */
            .whatsapp-logger-card {
                position: fixed;
                z-index: 10000;
                width: min(300px, calc(100vw - 24px));
                display: flex;
                flex-direction: column;
                max-height: min(60vh, 440px);
                border: 1px solid var(--wl-border);
                border-radius: var(--wl-radius);
                background: var(--wl-surface);
                color: var(--wl-text);
                box-shadow: 0 16px 40px rgba(0, 0, 0, 0.45), 0 2px 8px rgba(0, 0, 0, 0.25);
                font-family: inherit;
                overflow: hidden;
                animation: wl-card-in 170ms var(--wl-ease-out);
            }
            @keyframes wl-card-in {
                from { opacity: 0; transform: translateY(4px) scale(0.98); }
                to   { opacity: 1; transform: translateY(0) scale(1); }
            }
            .whatsapp-logger-card-head {
                padding: 10px 12px 8px;
                color: var(--wl-muted);
                font-size: 11.5px;
                font-weight: 500;
                font-variant-numeric: tabular-nums;
            }
            .whatsapp-logger-card-body { padding: 0 12px 10px; overflow-y: auto; }

            /* Hero snippet (the recovered / previous text) */
            .whatsapp-logger-hero {
                border: 1px solid var(--wl-border);
                border-left: 3px solid var(--wl-accent);
                border-radius: 8px;
                background: var(--wl-snippet);
                overflow: hidden;
            }
            .whatsapp-logger-hero.danger { border-left-color: var(--wl-danger); }
            .whatsapp-logger-hero-head {
                display: flex; align-items: center; justify-content: space-between; gap: 8px;
                padding: 7px 6px 7px 10px;
                border-bottom: 1px solid var(--wl-border);
            }
            .whatsapp-logger-hero-label { font-size: 11.5px; font-weight: 600; color: var(--wl-accent); font-variant-numeric: tabular-nums; }
            .whatsapp-logger-hero.danger .whatsapp-logger-hero-label { color: var(--wl-danger); }
            .whatsapp-logger-hero-text {
                padding: 9px 10px; font-size: 14px; line-height: 1.42; color: var(--wl-text); overflow-wrap: anywhere;
                display: -webkit-box; -webkit-line-clamp: 6; -webkit-box-orient: vertical; overflow: hidden;
            }

            .whatsapp-logger-card-foot { border-top: 1px solid var(--wl-border); }
            .whatsapp-logger-full-btn {
                width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 8px;
                padding: 10px 12px; border: 0; background: transparent;
                color: var(--wl-accent); font: inherit; font-size: 13px; font-weight: 600; cursor: pointer;
                transition: background-color 130ms var(--wl-ease-out);
            }
            .whatsapp-logger-full-btn:hover,
            .whatsapp-logger-full-btn:focus-visible { background: color-mix(in srgb, var(--wl-accent) 12%, transparent); outline: none; }

            .whatsapp-logger-card-empty { padding: 14px 12px; color: var(--wl-muted); font-size: 13px; line-height: 1.45; }
            .whatsapp-logger-skeleton {
                margin: 12px; height: 46px; border-radius: 8px;
                background: linear-gradient(90deg, rgba(255,255,255,0.04) 25%, rgba(255,255,255,0.08) 37%, rgba(255,255,255,0.04) 63%);
                background-size: 400% 100%; animation: wl-shimmer 1.3s ease-in-out infinite;
            }
            @keyframes wl-shimmer { from { background-position: 100% 0; } to { background-position: 0 0; } }

            /* ---- Right-side drawer (version ledger) ------------------------ */
            .whatsapp-logger-drawer {
                width: min(400px, 38vw); min-width: 332px; max-width: 440px;
                flex: 0 0 auto; display: flex; flex-direction: column; height: 100%;
                margin-right: calc(-1 * min(400px, 38vw));
                background: var(--wl-bg); border-left: 1px solid var(--wl-border);
                box-shadow: -12px 0 30px rgba(0, 0, 0, 0.22);
                transition: margin-right 240ms var(--wl-ease-out); z-index: 200;
            }
            .whatsapp-logger-drawer.open { margin-right: 0; }
            .whatsapp-logger-drawer-header {
                height: 59px; flex: 0 0 auto; padding: 0 8px 0 16px;
                display: flex; align-items: center; gap: 12px;
                background: var(--wl-panel); border-bottom: 1px solid var(--wl-border);
            }
            .whatsapp-logger-icon-btn {
                width: 40px; height: 40px; border: 0; border-radius: 999px;
                display: inline-flex; align-items: center; justify-content: center;
                color: var(--wl-muted); background: transparent; cursor: pointer;
                transition: color 130ms var(--wl-ease-out), background-color 130ms var(--wl-ease-out);
            }
            .whatsapp-logger-icon-btn:hover,
            .whatsapp-logger-icon-btn:focus-visible { color: var(--wl-text); background: rgba(255,255,255,0.06); outline: none; }
            .whatsapp-logger-drawer-title { flex: 1 1 auto; font-size: 16px; font-weight: 500; color: var(--wl-text); }
            .whatsapp-logger-chip {
                flex: 0 0 auto; display: inline-flex; align-items: center; gap: 4px;
                padding: 4px 9px; border-radius: 999px;
                font-size: 11px; font-weight: 600; color: var(--wl-muted);
                background: color-mix(in srgb, var(--wl-muted) 14%, transparent);
            }
            .whatsapp-logger-chip.synced { color: var(--wl-accent); background: color-mix(in srgb, var(--wl-accent) 14%, transparent); }

            .whatsapp-logger-drawer-body { flex: 1 1 auto; overflow-y: auto; padding: 16px; }
            .whatsapp-logger-drawer-body::-webkit-scrollbar { width: 7px; }
            .whatsapp-logger-drawer-body::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.12); border-radius: 4px; }

            .whatsapp-logger-section-label {
                margin: 4px 2px 10px; color: var(--wl-muted); font-size: 12px; font-weight: 600;
                font-variant-numeric: tabular-nums;
            }

            /* Ledger entry — no dots, no connector line. Hierarchy via rail + weight. */
            .whatsapp-logger-entry {
                margin-bottom: 12px; border-radius: 9px; overflow: hidden;
                border: 1px solid var(--wl-border);
                border-left: 3px solid var(--wl-accent);
                background: var(--wl-snippet);
            }
            .whatsapp-logger-entry.danger { border-left-color: var(--wl-danger); }
            /* the live "Now showing" row is intentionally subordinate */
            .whatsapp-logger-entry.now {
                border-left-color: color-mix(in srgb, var(--wl-muted) 60%, transparent);
                background: transparent;
            }
            .whatsapp-logger-entry-head {
                display: flex; align-items: center; justify-content: space-between; gap: 8px;
                padding: 7px 6px 7px 11px;
            }
            .whatsapp-logger-entry.now .whatsapp-logger-entry-head { padding-bottom: 2px; }
            .whatsapp-logger-entry-meta { min-width: 0; }
            .whatsapp-logger-entry-label { font-size: 12.5px; font-weight: 600; color: var(--wl-accent); }
            .whatsapp-logger-entry.danger .whatsapp-logger-entry-label { color: var(--wl-danger); }
            .whatsapp-logger-entry.now .whatsapp-logger-entry-label { color: var(--wl-muted); }
            .whatsapp-logger-entry-time { margin-top: 1px; font-size: 11px; color: var(--wl-muted); font-variant-numeric: tabular-nums; }
            .whatsapp-logger-entry-text {
                padding: 0 11px 10px; font-size: 14px; line-height: 1.42; color: var(--wl-text); overflow-wrap: anywhere;
            }
            .whatsapp-logger-entry.now .whatsapp-logger-entry-text { color: var(--wl-muted); }
            .whatsapp-logger-entry-text.clamped { display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
            .whatsapp-logger-readmore {
                margin: 0 11px 10px; border: 0; background: transparent; padding: 0;
                color: var(--wl-accent); font: inherit; font-size: 12px; font-weight: 600; cursor: pointer;
            }
            .whatsapp-logger-readmore:hover { text-decoration: underline; }

            .whatsapp-logger-copy {
                flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; gap: 4px;
                height: 28px; min-width: 28px; padding: 0 7px; border: 0; border-radius: 7px;
                background: transparent; color: var(--wl-muted);
                font: inherit; font-size: 11.5px; font-weight: 600; cursor: pointer;
                transition: color 130ms var(--wl-ease-out), background-color 130ms var(--wl-ease-out);
            }
            .whatsapp-logger-copy:hover,
            .whatsapp-logger-copy:focus-visible { color: var(--wl-text); background: rgba(255,255,255,0.07); outline: none; }
            .whatsapp-logger-copy.copied { color: var(--wl-accent); }

            .whatsapp-logger-foot-note {
                display: flex; gap: 8px; align-items: flex-start; margin-top: 6px; padding: 2px;
                color: var(--wl-muted); font-size: 12px; line-height: 1.45;
            }
            .whatsapp-logger-foot-note svg { flex: 0 0 auto; margin-top: 1px; }
            .whatsapp-logger-foot-note .on { color: var(--wl-accent); }

            /* ---- Left-rail panel (kept functional) ------------------------- */
            .whatsapp-logger-sidebar-surface { min-width: 0; display: flex; align-items: center; justify-content: center; }
            .whatsapp-logger-shell {
                width: min(520px, 82%); border: 1px solid var(--wl-border); border-radius: 12px; padding: 22px;
                background: color-mix(in srgb, var(--wl-panel) 72%, transparent); color: var(--wl-text);
                box-shadow: 0 12px 40px rgba(0, 0, 0, 0.18);
            }
            .whatsapp-logger-shell-title { margin: 12px 0 6px; font-size: 20px; font-weight: 500; }
            .whatsapp-logger-shell-copy { color: var(--wl-muted); font-size: 14px; line-height: 1.45; }

            @media (prefers-reduced-motion: reduce) {
                .whatsapp-logger-card, .whatsapp-logger-badge-btn, .whatsapp-logger-drawer, .whatsapp-logger-skeleton {
                    animation: none !important; transition: none !important;
                }
            }
        `;
        document.head.appendChild(style);
    }

    /* =========================================================================
       Copy
       ========================================================================= */

    async function copyText(text, button) {
        const iconOnly = button.dataset.iconOnly === "true";
        const restore = () => {
            button.classList.remove("copied");
            button.innerHTML = iconOnly ? svg("copy", 15) : `${svg("copy", 14)}<span>Copy</span>`;
        };
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(text);
            } else {
                const ta = document.createElement("textarea");
                ta.value = text;
                ta.style.position = "fixed";
                ta.style.opacity = "0";
                document.body.appendChild(ta);
                ta.select();
                document.execCommand("copy");
                ta.remove();
            }
            button.classList.add("copied");
            button.innerHTML = iconOnly ? svg("check", 15) : `${svg("check", 14)}<span>Copied</span>`;
        } catch (_) {
            button.innerHTML = iconOnly ? svg("close", 15) : `<span>Failed</span>`;
        }
        window.clearTimeout(button._wlCopyTimer);
        button._wlCopyTimer = window.setTimeout(restore, COPY_FEEDBACK_MS);
    }

    function makeCopyButton(getText, iconOnly) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "whatsapp-logger-copy";
        btn.dataset.iconOnly = iconOnly ? "true" : "false";
        btn.setAttribute("aria-label", "Copy this version");
        btn.innerHTML = iconOnly ? svg("copy", 15) : `${svg("copy", 14)}<span>Copy</span>`;
        btn.addEventListener("click", (event) => {
            event.stopPropagation();
            copyText(getText() || "", btn);
        });
        return btn;
    }

    /* =========================================================================
       History -> entries (newest first). DB is authoritative for the text.
       ========================================================================= */

    function buildEntries(context, history) {
        const edits = Array.isArray(history?.edits) ? history.edits.slice() : [];
        const priors = edits.sort((a, b) => (b.version || 0) - (a.version || 0)); // newest prior first
        const entries = [];

        if (context.isDeleted) {
            entries.push({
                role: "deleted",
                label: "Deleted message",
                time: context.msgTime ? `deleted ${context.msgTime}` : "deleted",
                text: history?.current_text || "",
                tone: "danger",
            });
        } else {
            entries.push({
                role: "now",
                label: "Now showing",
                time: context.msgTime || "live",
                text: history?.current_text || context.textContent || "",
                tone: "now",
            });
        }

        priors.forEach((edit, index) => {
            const oldest = index === priors.length - 1;
            const newest = index === 0;
            let label;
            if (oldest) label = "Original";
            else if (newest) label = "Before last edit";
            else label = "Earlier edit";
            entries.push({
                role: "prior",
                label,
                time: formatTimeShort(edit.edited_at),
                text: edit.text,
                tone: context.isDeleted ? "danger" : "accent",
            });
        });

        return entries;
    }

    // The single most useful recovered snippet for the compact card.
    function heroEntry(context, entries) {
        if (context.isDeleted) return entries[0]; // recovered text
        return entries[1] || entries[0];           // most recent prior, else fallback
    }

    /* =========================================================================
       Right-side drawer (full version ledger)
       ========================================================================= */

    function appContainer() {
        return document.querySelector(".two") || document.querySelector("[data-testid='app-wrapper']") || document.body;
    }

    function injectDrawer() {
        let drawer = document.getElementById(DRAWER_ID);
        if (drawer) return drawer;

        const container = appContainer();
        if (!container) return null;

        drawer = document.createElement("aside");
        drawer.id = DRAWER_ID;
        drawer.className = "whatsapp-logger-drawer";
        drawer.setAttribute("aria-label", "Message history");
        drawer.innerHTML = `
            <div class="whatsapp-logger-drawer-header">
                <button class="whatsapp-logger-icon-btn" data-role="close" aria-label="Close message history">${svg("close", 22)}</button>
                <div class="whatsapp-logger-drawer-title">Message history</div>
                <span class="whatsapp-logger-chip" data-role="sync">${svg("lock", 12)}<span>Local</span></span>
            </div>
            <div class="whatsapp-logger-drawer-body"></div>
        `;
        container.appendChild(drawer);
        drawer.querySelector('[data-role="close"]').addEventListener("click", () => drawer.classList.remove("open"));

        const main = document.querySelector("#main");
        if (main) main.style.minWidth = "0";

        return drawer;
    }

    function openDrawer(context, history) {
        const drawer = injectDrawer();
        if (!drawer) return;

        const body = drawer.querySelector(".whatsapp-logger-drawer-body");
        body.innerHTML = "";

        if (!history) {
            const empty = document.createElement("div");
            empty.className = "whatsapp-logger-card-empty";
            empty.textContent = "No local record — this message wasn't captured before it changed.";
            body.appendChild(empty);
            drawer.classList.add("open");
            return;
        }

        const entries = buildEntries(context, history);

        // sync chip (data-driven, honest)
        const synced = history?.cloud_synced === true;
        const chip = drawer.querySelector('[data-role="sync"]');
        chip.classList.toggle("synced", synced);
        chip.innerHTML = synced ? `${svg("cloud", 12)}<span>Synced</span>` : `${svg("lock", 12)}<span>Local</span>`;

        const label = document.createElement("div");
        label.className = "whatsapp-logger-section-label";
        label.textContent = `${entries.length} version${entries.length === 1 ? "" : "s"}`;
        body.appendChild(label);

        entries.forEach((entry) => body.appendChild(makeEntry(entry)));

        const note = document.createElement("div");
        note.className = "whatsapp-logger-foot-note";
        const captured = formatStampAt(history?.captured_at);
        note.innerHTML = synced
            ? `<span class="on">${svg("cloud", 16)}</span><span>Backed up &amp; end-to-end encrypted${captured ? ` &middot; captured ${escapeHtml(captured)}` : ""}.</span>`
            : `${svg("lock", 16)}<span>Saved locally on this PC${captured ? ` &middot; captured ${escapeHtml(captured)}` : ""}.</span>`;
        body.appendChild(note);

        drawer.classList.add("open");
    }

    function makeEntry(entry) {
        const el = document.createElement("div");
        el.className = `whatsapp-logger-entry ${entry.role === "now" ? "now" : ""} ${entry.tone === "danger" ? "danger" : ""}`.trim();

        const head = document.createElement("div");
        head.className = "whatsapp-logger-entry-head";
        const meta = document.createElement("div");
        meta.className = "whatsapp-logger-entry-meta";
        meta.innerHTML = `<div class="whatsapp-logger-entry-label">${escapeHtml(entry.label)}</div>${entry.time ? `<div class="whatsapp-logger-entry-time">${escapeHtml(entry.time)}</div>` : ""}`;
        head.append(meta, makeCopyButton(() => entry.text, true));

        const text = document.createElement("div");
        text.className = "whatsapp-logger-entry-text";
        text.textContent = entry.text || "—";

        el.append(head, text);

        if ((entry.text || "").length > READMORE_CHARS) {
            text.classList.add("clamped");
            const more = document.createElement("button");
            more.type = "button";
            more.className = "whatsapp-logger-readmore";
            more.textContent = "Read more";
            more.addEventListener("click", () => {
                const clamped = text.classList.toggle("clamped");
                more.textContent = clamped ? "Read more" : "Read less";
            });
            el.appendChild(more);
        }

        return el;
    }

    /* =========================================================================
       Compact "Diff-First" card
       ========================================================================= */

    function closeCard() {
        if (!state.activeCard) return;
        const { element, badge } = state.activeCard;
        element.remove();
        badge.classList.remove("active");
        badge.setAttribute("aria-expanded", "false");
        state.activeCard = null;
    }

    function openCard(badge, context) {
        if (state.activeCard?.badge === badge) {
            closeCard();
            return;
        }
        closeCard();

        const card = document.createElement("div");
        card.className = "whatsapp-logger-card";
        card.setAttribute("role", "dialog");
        card.setAttribute("aria-label", context.isDeleted ? "Deleted message history" : "Edit history");
        card.addEventListener("click", (event) => event.stopPropagation());
        card.innerHTML = `<div class="whatsapp-logger-skeleton"></div>`;

        document.body.appendChild(card);
        badge.classList.add("active");
        badge.setAttribute("aria-expanded", "true");
        state.activeCard = { element: card, badge, context, history: null };
        positionCard();

        queryMessageHistory(context.messageId)
            .then((history) => {
                if (state.activeCard?.element !== card) return;
                state.activeCard.history = history;
                renderCard();
            })
            .catch(() => {
                if (state.activeCard?.element !== card) return;
                card.innerHTML = `<div class="whatsapp-logger-card-empty">The local logger isn't connected yet. Keep WhatsApp open and try again.</div>`;
                positionCard();
            });
    }

    function renderCard() {
        const active = state.activeCard;
        if (!active) return;
        const { element: card, context, history } = active;

        if (!history) {
            card.innerHTML = `<div class="whatsapp-logger-card-empty">No local record — this message wasn't captured before it changed.</div>`;
            positionCard();
            return;
        }

        const entries = buildEntries(context, history);
        const hero = heroEntry(context, entries);
        const headLine = `${context.isDeleted ? "Deleted" : "Edited"} &middot; ${entries.length} version${entries.length === 1 ? "" : "s"}`;
        const showFull = entries.length > 1 || (hero?.text || "").length > LONG_HERO_CHARS;

        card.innerHTML = `
            <div class="whatsapp-logger-card-head">${headLine}</div>
            <div class="whatsapp-logger-card-body">
                <div class="whatsapp-logger-hero ${context.isDeleted ? "danger" : ""}">
                    <div class="whatsapp-logger-hero-head">
                        <span class="whatsapp-logger-hero-label"></span>
                    </div>
                    <div class="whatsapp-logger-hero-text"></div>
                </div>
            </div>
            ${showFull ? `<div class="whatsapp-logger-card-foot">
                <button class="whatsapp-logger-full-btn" type="button">
                    <span>View full history</span>${svg("chevron-right", 16)}
                </button>
            </div>` : ""}
        `;

        const heroLabel = context.isDeleted ? "Recovered message" : (hero?.label || "Previous");
        card.querySelector(".whatsapp-logger-hero-label").textContent = heroLabel;
        card.querySelector(".whatsapp-logger-hero-text").textContent = hero?.text || "—";
        card.querySelector(".whatsapp-logger-hero-head").appendChild(makeCopyButton(() => hero?.text, true));

        if (showFull) {
            card.querySelector(".whatsapp-logger-full-btn").addEventListener("click", (event) => {
                event.stopPropagation();
                closeCard();
                openDrawer(context, history);
            });
        }

        positionCard();
    }

    /* Collision-aware: clamp the card inside the message area (avoid chat list,
       chat header and the message-input bar). */
    function chatRegion() {
        const main = document.querySelector("#main");
        const r = main ? main.getBoundingClientRect() : { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
        return {
            left: r.left + 8,
            right: r.right - 8,
            top: r.top + 60 + 8,      // below the chat header
            bottom: r.bottom - 64 - 8, // above the message input
        };
    }

    function positionCard() {
        const active = state.activeCard;
        if (!active) return;
        const { element: card, badge } = active;

        const rect = badge.getBoundingClientRect();
        const region = chatRegion();
        const margin = 8;

        if (rect.bottom < region.top - 40 || rect.top > region.bottom + 40) {
            closeCard();
            return;
        }

        const regionH = Math.max(160, region.bottom - region.top);
        const spaceBelow = region.bottom - rect.bottom - margin;
        const spaceAbove = rect.top - region.top - margin;
        const placeBelow = spaceBelow >= spaceAbove;
        const avail = Math.max(140, placeBelow ? spaceBelow : spaceAbove);

        card.style.maxHeight = `${Math.min(440, Math.round(window.innerHeight * 0.6), avail, regionH)}px`;

        const width = card.offsetWidth;
        const height = card.offsetHeight;

        // anchor near the badge's left edge, then clamp into the chat region
        let left = rect.left;
        left = Math.max(region.left, Math.min(left, region.right - width));

        let top = placeBelow ? rect.bottom + margin : rect.top - height - margin;
        top = Math.max(region.top, Math.min(top, region.bottom - height));

        card.style.left = `${left}px`;
        card.style.top = `${top}px`;
        card.style.transformOrigin = placeBelow ? "top left" : "bottom left";
    }

    function scheduleReposition() {
        if (state.repositionRaf) return;
        state.repositionRaf = window.requestAnimationFrame(() => {
            state.repositionRaf = 0;
            if (state.activeCard) positionCard();
        });
    }

    /* =========================================================================
       Bubble decoration
       ========================================================================= */

    function getCleanMessageText(bubble) {
        // For replies the FIRST .selectable-text is the quoted message; the real
        // body is the LAST one. (We still prefer the DB text upstream.)
        const sels = bubble.querySelectorAll("span.selectable-text");
        if (sels.length) return sels[sels.length - 1].textContent || "";
        const text = bubble.textContent || "";
        if (text.includes("This message was deleted")) return "This message was deleted";
        return text.replace(/\s+/g, " ").trim();
    }

    function getMetaContainer(bubble) {
        const candidates = [
            ...bubble.querySelectorAll('[data-testid*="msg-meta"], [data-testid*="message-meta"], span[aria-label*=":"]'),
            ...bubble.querySelectorAll("span[dir='auto'], div[class*='meta'], span[class*='time']"),
        ];
        return candidates.find((node) => {
            const text = node.textContent || "";
            return /\d{1,2}:\d{2}/.test(text) || text.includes("Edited");
        });
    }

    function findBadgeHost(bubble) {
        const row = bubble.getBoundingClientRect();
        const candidates = [...bubble.querySelectorAll("div, span")]
            .map((element) => ({ element, rect: element.getBoundingClientRect() }))
            .filter(({ rect }) => (
                rect.width >= 44 &&
                rect.height >= 24 &&
                rect.width < row.width - 80 &&
                rect.left >= row.left &&
                rect.right <= row.right
            ))
            .sort((a, b) => (b.rect.width * b.rect.height) - (a.rect.width * a.rect.height));

        return candidates[0]?.element || bubble;
    }

    function decorateMessageBubbles(root = document) {
        const main = document.querySelector("#main");
        if (!main) return;

        const scope = root instanceof Element && main.contains(root) ? root : main;
        const bubbles = scope.matches?.("[data-id]") ? [scope] : [...scope.querySelectorAll("[data-id]")];

        for (const bubble of bubbles) {
            const messageId = bubble.getAttribute("data-id");
            if (!messageId || bubble.dataset.whatsappLoggerDecorated === "true") continue;

            const meta = getMetaContainer(bubble);
            const text = bubble.textContent || "";
            const isDeleted = text.includes("This message was deleted");
            const isEdited = !isDeleted && (
                (meta && meta.textContent.includes("Edited")) ||
                [...bubble.querySelectorAll("span")].some((span) => (span.textContent || "").trim() === "Edited")
            );

            if (!isDeleted && !isEdited) continue;

            const badgeHost = findBadgeHost(bubble);
            badgeHost.dataset.whatsappLoggerBadgeHost = "true";
            if (getComputedStyle(badgeHost).position === "static") {
                badgeHost.style.position = "relative";
            }

            const badge = document.createElement("button");
            badge.type = "button";
            badge.className = `whatsapp-logger-badge-btn${isDeleted ? " deleted" : ""}`;
            badge.setAttribute("aria-label", isDeleted ? "Deleted message history" : "Edit history");
            badge.setAttribute("aria-haspopup", "dialog");
            badge.setAttribute("aria-expanded", "false");
            badge.setAttribute("title", isDeleted ? "Deleted message history" : "Edit history");
            badge.innerHTML = svg("history", 14);

            const timeText = ((meta && meta.textContent) || "").replace("Edited", "").trim().match(/\d{1,2}:\d{2}\s*[ap]m?/i)?.[0] || "";
            badge.addEventListener("click", (event) => {
                event.preventDefault();
                event.stopPropagation();
                openCard(badge, {
                    messageId,
                    isDeleted,
                    textContent: getCleanMessageText(bubble),
                    msgTime: timeText,
                });
            });

            badgeHost.appendChild(badge);
            bubble.dataset.whatsappLoggerDecorated = "true";
        }
    }

    function scheduleDecorate(root) {
        window.clearTimeout(state.scanTimer);
        state.scanTimer = window.setTimeout(() => decorateMessageBubbles(root), SCAN_DEBOUNCE_MS);
    }

    function startObserver() {
        if (state.observer) return;
        state.observer = new MutationObserver((mutations) => {
            let target = null;
            for (const mutation of mutations) {
                if (mutation.addedNodes.length) {
                    target = mutation.target;
                    break;
                }
            }
            if (target) scheduleDecorate(target);
        });
        state.observer.observe(document.body, { childList: true, subtree: true });
    }

    /* =========================================================================
       Left-rail panel (out of scope; kept functional)
       ========================================================================= */

    function toggleLoggerPanel() {
        const container = appContainer();
        if (!container) return;

        let panel = document.getElementById(PANEL_ID);
        const button = document.getElementById(SIDEBAR_ID);

        if (!panel) {
            panel = document.createElement("div");
            panel.id = PANEL_ID;
            panel.className = "whatsapp-logger-sidebar-surface";
            panel.style.position = "absolute";
            panel.style.inset = "0 0 0 0";
            panel.style.zIndex = "180";
            panel.style.display = "none";
            panel.innerHTML = `
                <div class="whatsapp-logger-shell">
                    <svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path fill="currentColor" d="${iconPath("panel")}"/></svg>
                    <div class="whatsapp-logger-shell-title">Local message history</div>
                    <div class="whatsapp-logger-shell-copy">History appears on edited and deleted message bubbles. Hover a changed message and select the history mark on its left.</div>
                </div>
            `;
            container.appendChild(panel);
        }

        const visible = panel.style.display !== "none";
        panel.style.display = visible ? "none" : "flex";
        button?.setAttribute("aria-pressed", String(!visible));
    }

    function injectSidebarButton() {
        if (document.getElementById(SIDEBAR_ID)) return;

        const footer = document.querySelector('[data-testid="navbar-footer-section"]');
        const inner = footer?.firstElementChild;
        const template = inner?.firstElementChild;
        if (!inner || !template) return;

        const wrapper = template.cloneNode(true);
        wrapper.id = "whatsapp-logger-btn-wrapper";
        const button = wrapper.querySelector("button");
        if (!button) return;

        button.id = SIDEBAR_ID;
        button.setAttribute("aria-label", "Local message history");
        button.setAttribute("title", "Local message history");
        button.setAttribute("aria-pressed", "false");

        const buttonSvg = button.querySelector("svg") || document.createElementNS("http://www.w3.org/2000/svg", "svg");
        buttonSvg.setAttribute("viewBox", "0 0 24 24");
        buttonSvg.setAttribute("width", "24");
        buttonSvg.setAttribute("height", "24");
        buttonSvg.innerHTML = `<path fill="currentColor" d="${iconPath("panel")}"/>`;
        if (!buttonSvg.parentElement) button.appendChild(buttonSvg);

        button.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            toggleLoggerPanel();
        });

        inner.insertBefore(wrapper, template);
    }

    /* =========================================================================
       Global listeners + lifecycle
       ========================================================================= */

    function installGlobalListeners() {
        const onDocClick = (event) => {
            if (state.activeCard && !event.target.closest(".whatsapp-logger-card, .whatsapp-logger-badge-btn")) {
                closeCard();
            }
            const panel = document.getElementById(PANEL_ID);
            const button = document.getElementById(SIDEBAR_ID);
            if (panel && panel.style.display !== "none" && !event.target.closest(`#${SIDEBAR_ID}, #${PANEL_ID}`)) {
                panel.style.display = "none";
                button?.setAttribute("aria-pressed", "false");
            }
        };
        const onKey = (event) => {
            if (event.key !== "Escape") return;
            if (state.activeCard) {
                const badge = state.activeCard.badge;
                closeCard();
                badge?.focus();
            } else {
                document.getElementById(DRAWER_ID)?.classList.remove("open");
            }
        };
        const onScroll = () => { if (state.activeCard) scheduleReposition(); };
        const onResize = () => { if (state.activeCard) scheduleReposition(); };

        document.addEventListener("click", onDocClick, true);
        document.addEventListener("keydown", onKey, true);
        window.addEventListener("scroll", onScroll, true);
        window.addEventListener("resize", onResize);

        state.disposers.push(() => document.removeEventListener("click", onDocClick, true));
        state.disposers.push(() => document.removeEventListener("keydown", onKey, true));
        state.disposers.push(() => window.removeEventListener("scroll", onScroll, true));
        state.disposers.push(() => window.removeEventListener("resize", onResize));
    }

    // A prior version of this plugin may still be in the DOM (the logger re-injects on
    // every reconnect without a page reload). The previous dispose() can't know about
    // this build's elements, so wipe ALL of our prior injection before re-decorating —
    // otherwise stale badges keep their old click handlers and new decoration is skipped.
    function hardResetPriorInjection() {
        document.getElementById(STYLE_ID)?.remove();
        document.getElementById(DRAWER_ID)?.remove();
        document.getElementById(PANEL_ID)?.remove();
        for (const badge of document.querySelectorAll(".whatsapp-logger-badge-btn")) badge.remove();
        for (const el of document.querySelectorAll("[data-whatsapp-logger-decorated]")) {
            delete el.dataset.whatsappLoggerDecorated;
        }
        for (const el of document.querySelectorAll("[data-whatsapp-logger-badge-host]")) {
            delete el.dataset.whatsappLoggerBadgeHost;
        }
        document.querySelector(".whatsapp-logger-card")?.remove();
    }

    function bootstrap() {
        hardResetPriorInjection();
        injectStyles();
        injectSidebarButton();
        decorateMessageBubbles();
        startObserver();
        registerWppListeners();

        const interval = window.setInterval(() => {
            injectStyles();
            injectSidebarButton();
            decorateMessageBubbles();
        }, 2500);
        state.disposers.push(() => window.clearInterval(interval));
    }

    state.dispose = () => {
        closeCard();
        if (state.repositionRaf) window.cancelAnimationFrame(state.repositionRaf);
        for (const disposer of state.disposers) disposer();
        state.observer?.disconnect();
        document.getElementById(DRAWER_ID)?.remove();
        for (const badge of document.querySelectorAll(".whatsapp-logger-badge-btn")) badge.remove();
        for (const el of document.querySelectorAll('[data-whatsapp-logger-decorated]')) delete el.dataset.whatsappLoggerDecorated;
        for (const el of document.querySelectorAll('[data-whatsapp-logger-badge-host]')) delete el.dataset.whatsappLoggerBadgeHost;
        for (const [eventName, handler] of state.wppHandlers) {
            try {
                window.WPP?.off?.(eventName, handler);
            } catch (_) {}
        }
    };

    installGlobalListeners();
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", bootstrap, { once: true });
    } else {
        bootstrap();
    }
})();
