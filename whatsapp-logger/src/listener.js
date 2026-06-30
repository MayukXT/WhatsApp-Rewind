(function () {
    const PLUGIN = "__whatsappLoggerPlugin";
    const STYLE_ID = "whatsapp-logger-styles";
    const DRAWER_ID = "whatsapp-logger-drawer";
    const SIDEBAR_ID = "whatsapp-logger-btn";
    const PANEL_ID = "whatsapp-logger-panel";
    const PANEL_STYLE_ID = "whatsapp-logger-panel-styles";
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

    // Aggregate snapshot for the settings panel (Surface 2): counts + recent
    // changed messages. Mirrors queryMessageHistory's request/response dance.
    function queryOverview() {
        return new Promise((resolve, reject) => {
            const requestId = `wo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
            const timeout = window.setTimeout(() => {
                window.whatsappLoggerBindingCallbacks.delete(requestId);
                reject(new Error("Overview request timed out"));
            }, 4000);

            window.whatsappLoggerBindingCallbacks.set(requestId, {
                resolve: (value) => {
                    window.clearTimeout(timeout);
                    resolve(value);
                },
                reject: (error) => {
                    window.clearTimeout(timeout);
                    reject(error);
                },
            });

            if (!safeBinding({ event: "get_overview", requestId })) {
                window.clearTimeout(timeout);
                window.whatsappLoggerBindingCallbacks.delete(requestId);
                reject(new Error("Native bridge is not connected"));
            }
        });
    }

    // Generic request/response bridge call for settings-panel actions
    // (export_history, clear_all). Same requestId dance as the queries above.
    function bridgeRequest(event, extra, timeoutMs) {
        return new Promise((resolve, reject) => {
            const requestId = `wb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
            const timeout = window.setTimeout(() => {
                window.whatsappLoggerBindingCallbacks.delete(requestId);
                reject(new Error(`${event} request timed out`));
            }, timeoutMs || 8000);

            window.whatsappLoggerBindingCallbacks.set(requestId, {
                resolve: (value) => { window.clearTimeout(timeout); resolve(value); },
                reject: (error) => { window.clearTimeout(timeout); reject(error); },
            });

            if (!safeBinding(Object.assign({ event, requestId }, extra || {}))) {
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
            case "rewind":
                return "M11 18V6l-8.5 6 8.5 6Zm.5-6 8.5 6V6l-8.5 6Z";
            case "home":
                return "M12 3 3 10v11h6v-6h6v6h6V10L12 3Z";
            case "plug":
                return "M14.83 9.17 18 6l-1.41-1.41-3.18 3.17 1.42 1.41ZM17 12a5 5 0 0 0-5-5l-2 2 6 6 2-2a5 5 0 0 0-1-1Zm-9.83.83L4 16l1.41 1.41 3.18-3.17-1.42-1.41ZM7 12l-2 2a5 5 0 0 0 6 6l2-2-6-6Z";
            case "stack":
                return "M3 7h18v2H3V7Zm0 4h18v2H3v-2Zm0 4h18v2H3v-2Z";
            case "key":
                return "M14 6a4 4 0 1 0-3.87 5l.87.99V14H13v2h2v2h3l2-2v-1l-5.13-5.13A4 4 0 0 0 14 6Zm-4 4a2 2 0 1 1 0-4 2 2 0 0 1 0 4Z";
            case "swap":
                return "M7 7h10l-3-3 1.4-1.4L21 8l-5.6 5.4L14 12l3-3H7V7Zm10 10H7l3 3-1.4 1.4L3 16l5.6-5.4L10 12l-3 3h10v2Z";
            case "info":
                return "M11 7h2v2h-2V7Zm0 4h2v6h-2v-6Zm1-9a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16Z";
            case "shield":
                return "M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3Zm-1 14-4-4 1.4-1.4L11 13.2l4.6-4.6L17 10l-6 6Z";
            case "gear":
                return "M19.4 13a7.8 7.8 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-1.7-1l-.4-2.5h-4l-.4 2.5a7.6 7.6 0 0 0-1.7 1l-2.4-1-2 3.4L4.6 11a7.8 7.8 0 0 0 0 2l-2 1.6 2 3.4 2.4-1c.5.4 1.1.7 1.7 1l.4 2.5h4l.4-2.5c.6-.3 1.2-.6 1.7-1l2.4 1 2-3.4-2-1.6ZM12 15a3 3 0 1 1 0-6 3 3 0 0 1 0 6Z";
            case "search":
                return "M15.5 14h-.8l-.3-.3a6.5 6.5 0 1 0-.7.7l.3.3v.8l5 5 1.5-1.5-5-5Zm-6 0a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9Z";
            case "pencil":
                return "M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25ZM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83Z";
            case "download":
                return "M5 20h14v-2H5v2ZM12 4v8.17l3.59-3.58L17 10l-5 5-5-5 1.41-1.41L11 12.17V4h2Z";
            case "upload":
                return "M5 20h14v-2H5v2ZM12 4 7 9l1.41 1.41L11 7.83V16h2V7.83l2.59 2.58L17 9l-5-5Z";
            case "monitor":
                return "M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-5v2h3v2H6v-2h3v-2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm0 2v9h16V6H4Z";
            case "more":
                return "M12 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm0 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z";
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
                margin: 18px 2px 10px; color: var(--wl-muted); font-size: 12px; font-weight: 600;
                letter-spacing: .02em; font-variant-numeric: tabular-nums;
            }
            .whatsapp-logger-section-label:first-child { margin-top: 2px; }

            /* ---- Current-message hero card (the single anchor; text shown once) ---- */
            .wl-cur {
                border: 1px solid var(--wl-border); border-left: 3px solid var(--wl-accent);
                border-radius: var(--wl-radius); background: var(--wl-surface); padding: 13px 14px;
            }
            .wl-cur.danger { border-left-color: var(--wl-danger); }
            .wl-cur__top { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
            .wl-cur__label {
                font-size: 11px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase;
                color: var(--wl-muted); padding-top: 4px;
            }
            .wl-cur__text { margin-top: 7px; font-size: 15px; line-height: 1.4; color: var(--wl-text); overflow-wrap: anywhere; }
            .wl-cur__meta {
                margin-top: 9px; display: flex; align-items: center; gap: 7px;
                font-size: 12px; color: var(--wl-muted); font-variant-numeric: tabular-nums;
            }
            .wl-cur__meta .dot { width: 6px; height: 6px; border-radius: 999px; background: var(--wl-accent); }
            .wl-cur.danger .wl-cur__meta .dot { background: var(--wl-danger); }

            /* ---- Version timeline (dots + connector; connector never overruns) ---- */
            .wl-tl { position: relative; margin: 0 2px; }
            .wl-tl__item { position: relative; padding: 0 0 16px 26px; }
            .wl-tl__item:last-child { padding-bottom: 2px; }
            /* connector segment is drawn per item EXCEPT the last → no overrun past the final dot */
            .wl-tl__item:not(:last-child)::before {
                content: ""; position: absolute; left: 6px; top: 15px; bottom: -1px; width: 2px;
                background: var(--wl-border);
            }
            .wl-tl__dot {
                position: absolute; left: 1px; top: 3px; width: 12px; height: 12px; border-radius: 999px;
                border: 2px solid var(--wl-muted); background: var(--wl-bg); box-sizing: border-box;
            }
            .wl-tl__item.is-current .wl-tl__dot { border-color: var(--wl-accent); background: var(--wl-accent); }
            .wl-tl__item.danger .wl-tl__dot { border-color: var(--wl-danger); }
            .wl-tl__item.original .wl-tl__dot { border-color: var(--wl-accent); }
            .wl-tl__head { display: flex; align-items: center; gap: 8px; min-height: 18px; }
            .wl-tl__label { font-size: 13px; font-weight: 600; color: var(--wl-text); }
            .wl-tl__item.is-current .wl-tl__label { color: var(--wl-muted); }
            .wl-tl__time { font-size: 11px; color: var(--wl-muted); font-variant-numeric: tabular-nums; }
            .wl-tl__spacer { flex: 1 1 auto; }
            .wl-tl__text { margin-top: 5px; font-size: 14px; line-height: 1.42; color: var(--wl-text); overflow-wrap: anywhere; }
            .wl-tl__text.clamped { display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
            .wl-tl__readmore {
                margin-top: 4px; border: 0; background: transparent; padding: 0;
                color: var(--wl-accent); font: inherit; font-size: 12px; font-weight: 600; cursor: pointer;
            }
            .wl-tl__readmore:hover { text-decoration: underline; }
            .wl-menu-btn {
                flex: 0 0 auto; width: 26px; height: 26px; border: 0; border-radius: 6px;
                display: inline-flex; align-items: center; justify-content: center;
                background: transparent; color: var(--wl-muted); cursor: pointer;
                transition: color 130ms var(--wl-ease-out), background-color 130ms var(--wl-ease-out);
            }
            .wl-menu-btn:hover, .wl-menu-btn:focus-visible { color: var(--wl-text); background: rgba(255,255,255,0.07); outline: none; }
            .wl-menu-btn.copied { color: var(--wl-accent); }
            .wl-menu {
                position: fixed; z-index: 300; min-width: 170px; padding: 5px;
                background: var(--wl-surface); border: 1px solid var(--wl-border); border-radius: 10px;
                box-shadow: 0 12px 34px rgba(0,0,0,0.45);
                animation: wl-pop 150ms var(--wl-ease-out);
            }
            @keyframes wl-pop { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: none; } }
            .wl-menu button {
                width: 100%; display: flex; align-items: center; gap: 10px; padding: 8px 9px;
                border: 0; border-radius: 7px; background: transparent; color: var(--wl-text);
                font: inherit; font-size: 13px; text-align: left; cursor: pointer;
            }
            .wl-menu button:hover { background: rgba(255,255,255,0.06); }
            .wl-menu button svg { flex: 0 0 auto; color: var(--wl-muted); }

            /* ---- Captured-on card ---- */
            .wl-cap {
                display: flex; align-items: center; gap: 12px; margin-top: 4px; padding: 12px 14px;
                border: 1px solid var(--wl-border); border-radius: var(--wl-radius); background: var(--wl-surface);
            }
            .wl-cap__icon {
                flex: 0 0 auto; width: 34px; height: 34px; border-radius: 9px;
                display: inline-flex; align-items: center; justify-content: center;
                background: var(--wl-snippet); color: var(--wl-muted);
            }
            .wl-cap__title { font-size: 13.5px; font-weight: 600; color: var(--wl-text); }
            .wl-cap__sub { margin-top: 1px; font-size: 12px; color: var(--wl-muted); font-variant-numeric: tabular-nums; }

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
            .whatsapp-logger-foot-note .wl-learn {
                border: 0; background: transparent; padding: 0; font: inherit; font-weight: 600;
                color: var(--wl-accent); cursor: pointer;
            }
            .whatsapp-logger-foot-note .wl-learn:hover { text-decoration: underline; }
            .whatsapp-logger-foot-note .wl-learn-more { color: var(--wl-muted); }

            @media (prefers-reduced-motion: reduce) {
                .whatsapp-logger-card, .whatsapp-logger-badge-btn, .whatsapp-logger-drawer, .whatsapp-logger-skeleton, .wl-menu {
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
        drawer.querySelector('[data-role="close"]').addEventListener("click", () => { closeVersionMenu(); drawer.classList.remove("open"); });

        const main = document.querySelector("#main");
        if (main) main.style.minWidth = "0";

        return drawer;
    }

    function openDrawer(context, history) {
        const drawer = injectDrawer();
        if (!drawer) return;

        const body = drawer.querySelector(".whatsapp-logger-drawer-body");
        body.innerHTML = "";
        closeVersionMenu();

        if (!history) {
            const empty = document.createElement("div");
            empty.className = "whatsapp-logger-card-empty";
            empty.textContent = "No local record — this message wasn't captured before it changed.";
            body.appendChild(empty);
            drawer.classList.add("open");
            return;
        }

        const entries = buildEntries(context, history);
        const current = entries[0];
        const priors = entries.slice(1);
        const isDeleted = !!context.isDeleted;

        // honest, data-driven sync chip
        const synced = history?.cloud_synced === true;
        const chip = drawer.querySelector('[data-role="sync"]');
        chip.classList.toggle("synced", synced);
        chip.innerHTML = synced ? `${svg("cloud", 12)}<span>Synced</span>` : `${svg("lock", 12)}<span>Local</span>`;

        // 1) Current-message hero card — the single anchor; current text shown once here.
        body.appendChild(makeCurrentCard(current, isDeleted));

        // 2) Version timeline. The top node mirrors the hero state but carries NO text
        //    (no duplication); the priors below carry the recovered text + a ⋮ menu.
        const histLabel = document.createElement("div");
        histLabel.className = "whatsapp-logger-section-label";
        histLabel.textContent = `History · ${entries.length} version${entries.length === 1 ? "" : "s"}`;
        body.appendChild(histLabel);

        const tl = document.createElement("div");
        tl.className = "wl-tl";
        tl.appendChild(makeTimelineNode({
            label: isDeleted ? "Deleted" : "Current",
            time: current.time,
            text: null,
            kind: isDeleted ? "danger" : "current",
        }));
        priors.forEach((p, i) => tl.appendChild(makeTimelineNode({
            label: p.label,
            time: p.time,
            text: p.text,
            kind: i === priors.length - 1 ? "original" : (isDeleted ? "danger" : "prior"),
        })));
        body.appendChild(tl);

        // 3) Captured-on card.
        const captured = formatStampAt(history?.captured_at);
        const cap = document.createElement("div");
        cap.className = "wl-cap";
        cap.innerHTML = `
            <span class="wl-cap__icon">${svg("monitor", 18)}</span>
            <div>
                <div class="wl-cap__title">This PC</div>
                <div class="wl-cap__sub">${captured ? `Captured ${escapeHtml(captured)}` : "Captured locally"}</div>
            </div>`;
        body.appendChild(cap);

        // 4) Footer note + Learn more (self-contained progressive disclosure).
        body.appendChild(makeFooterNote(synced));

        drawer.classList.add("open");
    }

    function makeCurrentCard(current, isDeleted) {
        const card = document.createElement("div");
        card.className = `wl-cur ${isDeleted ? "danger" : ""}`.trim();

        const top = document.createElement("div");
        top.className = "wl-cur__top";
        top.innerHTML = `<div class="wl-cur__label">${isDeleted ? "Deleted message" : "Current message"}</div>`;
        top.appendChild(makeCopyButton(() => current?.text || "", true));

        const text = document.createElement("div");
        text.className = "wl-cur__text";
        text.textContent = current?.text || "—";

        const meta = document.createElement("div");
        meta.className = "wl-cur__meta";
        const verb = isDeleted ? "Deleted" : "Edited";
        meta.innerHTML = `<span class="dot"></span><span>${verb}${current?.time ? ` · ${escapeHtml(current.time)}` : ""}</span>`;

        card.append(top, text, meta);
        return card;
    }

    function makeTimelineNode({ label, time, text, kind }) {
        const item = document.createElement("div");
        item.className = ["wl-tl__item",
            kind === "current" ? "is-current" : "",
            kind === "danger" ? "danger" : "",
            kind === "original" ? "original" : ""].filter(Boolean).join(" ");

        const dot = document.createElement("span");
        dot.className = "wl-tl__dot";

        const head = document.createElement("div");
        head.className = "wl-tl__head";
        head.innerHTML = `<span class="wl-tl__label">${escapeHtml(label)}</span>` +
            `${time ? `<span class="wl-tl__time">${escapeHtml(time)}</span>` : ""}` +
            `<span class="wl-tl__spacer"></span>`;
        item.append(dot, head);

        if (text != null) {
            const menuBtn = document.createElement("button");
            menuBtn.type = "button";
            menuBtn.className = "wl-menu-btn";
            menuBtn.setAttribute("aria-label", "Version options");
            menuBtn.setAttribute("aria-haspopup", "menu");
            menuBtn.innerHTML = svg("more", 18);
            menuBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                openVersionMenu(menuBtn, { label, time, text });
            });
            head.appendChild(menuBtn);

            const textEl = document.createElement("div");
            textEl.className = "wl-tl__text";
            textEl.textContent = text || "—";
            item.appendChild(textEl);

            if ((text || "").length > READMORE_CHARS) {
                textEl.classList.add("clamped");
                const more = document.createElement("button");
                more.type = "button";
                more.className = "wl-tl__readmore";
                more.textContent = "Read more";
                more.addEventListener("click", () => {
                    const clamped = textEl.classList.toggle("clamped");
                    more.textContent = clamped ? "Read more" : "Read less";
                });
                item.appendChild(more);
            }
        }
        return item;
    }

    /* per-version overflow (⋮) menu */
    function closeVersionMenu() {
        if (state._versionMenu) { state._versionMenu.remove(); state._versionMenu = null; }
        if (state._versionMenuDoc) {
            document.removeEventListener("mousedown", state._versionMenuDoc, true);
            document.removeEventListener("keydown", state._versionMenuDoc, true);
            state._versionMenuDoc = null;
        }
    }

    function openVersionMenu(anchor, entry) {
        if (state._versionMenu) { closeVersionMenu(); return; }

        const flash = () => {
            anchor.classList.add("copied");
            anchor.innerHTML = svg("check", 18);
            window.clearTimeout(anchor._wlT);
            anchor._wlT = window.setTimeout(() => {
                anchor.classList.remove("copied");
                anchor.innerHTML = svg("more", 18);
            }, COPY_FEEDBACK_MS);
        };
        const mk = (icon, label, fn) => {
            const b = document.createElement("button");
            b.type = "button";
            b.setAttribute("role", "menuitem");
            b.innerHTML = `${svg(icon, 16)}<span>${label}</span>`;
            b.addEventListener("click", (e) => { e.stopPropagation(); fn(); closeVersionMenu(); });
            return b;
        };

        const menu = document.createElement("div");
        menu.className = "wl-menu";
        menu.setAttribute("role", "menu");
        menu.appendChild(mk("copy", "Copy text", () => { writeClipboard(entry.text); flash(); }));
        menu.appendChild(mk("copy", "Copy with time", () => {
            writeClipboard(entry.time ? `[${entry.time}] ${entry.text}` : entry.text); flash();
        }));
        document.body.appendChild(menu);

        const r = anchor.getBoundingClientRect();
        const mw = menu.offsetWidth || 170;
        menu.style.top = `${Math.round(r.bottom + 6)}px`;
        menu.style.left = `${Math.round(Math.max(8, Math.min(r.right - mw, window.innerWidth - mw - 8)))}px`;
        state._versionMenu = menu;

        const onDoc = (ev) => {
            if (ev.type === "keydown") {
                if (ev.key === "Escape") closeVersionMenu();
                return;
            }
            if (!menu.contains(ev.target) && ev.target !== anchor) closeVersionMenu();
        };
        state._versionMenuDoc = onDoc;
        window.setTimeout(() => {
            document.addEventListener("mousedown", onDoc, true);
            document.addEventListener("keydown", onDoc, true);
        }, 0);
    }

    function writeClipboard(text) {
        const value = text || "";
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(value);
                return;
            }
        } catch (_) { /* fall through */ }
        try {
            const ta = document.createElement("textarea");
            ta.value = value; ta.style.position = "fixed"; ta.style.opacity = "0";
            document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove();
        } catch (_) { /* ignore */ }
    }

    function makeFooterNote(synced) {
        const note = document.createElement("div");
        note.className = "whatsapp-logger-foot-note";
        note.innerHTML = synced
            ? `<span class="on">${svg("cloud", 16)}</span><span>Backed up &amp; end-to-end encrypted on your account. <button type="button" class="wl-learn">Learn more</button><span class="wl-learn-more" hidden> — versions are encrypted in your private backup; only you can read them.</span></span>`
            : `${svg("lock", 16)}<span>Messages are captured and stored locally on this device. <button type="button" class="wl-learn">Learn more</button><span class="wl-learn-more" hidden> — nothing leaves your PC; history lives in an encrypted local database only you can open.</span></span>`;
        const btn = note.querySelector(".wl-learn");
        const more = note.querySelector(".wl-learn-more");
        btn.addEventListener("click", () => {
            if (more.hasAttribute("hidden")) { more.removeAttribute("hidden"); btn.textContent = "Show less"; }
            else { more.setAttribute("hidden", ""); btn.textContent = "Learn more"; }
        });
        return note;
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
       Settings panel (Surface 2) — premium neutral UI injected over WhatsApp.
       Scoped entirely under #whatsapp-logger-panel so it can never leak into
       WhatsApp's own styles. Sits to the RIGHT of WhatsApp's real rail (whose
       Rewind button opened it) — we never re-draw WhatsApp's sidebar.
       ========================================================================= */

    const panelState = {
        section: "home",
        overview: null,
        loading: false,
        enabled: true,
        filter: "all",
        search: "",
        narrowObserver: null,
    };

    const PANEL_MENU = [
        { group: "Overview", items: [
            { id: "home", label: "Home", icon: "home" },
            { id: "connections", label: "Connections", icon: "plug" },
        ] },
        { group: "Data & access", items: [
            { id: "captured", label: "All captured messages", icon: "stack" },
            { id: "passkey", label: "Passkey", icon: "key" },
            { id: "importexport", label: "Import / Export", icon: "swap" },
        ] },
        { group: "General", items: [
            { id: "about", label: "About", icon: "info" },
            { id: "delete", label: "Delete extension", icon: "trash", danger: true },
        ] },
    ];

    const SECTION_META = {
        home: { title: "Home", sub: "Your local message vault at a glance" },
        connections: { title: "Connections", sub: "How Rewind talks to WhatsApp on this PC" },
        captured: { title: "All captured messages", sub: "Every edit and deletion kept on this device" },
        passkey: { title: "Passkey", sub: "The key that encrypts your local vault" },
        importexport: { title: "Import / Export", sub: "Move your encrypted history in and out" },
        about: { title: "About", sub: "WhatsApp Rewind — local, private, yours" },
        delete: { title: "Delete extension", sub: "Remove Rewind and its local data" },
    };

    function injectPanelStyles() {
        if (document.getElementById(PANEL_STYLE_ID)) return;
        const style = document.createElement("style");
        style.id = PANEL_STYLE_ID;
        style.textContent = panelCss();
        document.head.appendChild(style);
    }

    function panelCss() {
        return `
        #${PANEL_ID} {
            --x-window:#161717; --x-panel:#1D1D1D; --x-card:#242525; --x-hover:#2c2d2d;
            --x-inset:#121313; --x-line:rgba(255,255,255,.07); --x-line-2:rgba(255,255,255,.12);
            --x-green:#25d366; --x-green-deep:#00a884; --x-red:#f15c6d; --x-amber:#f0b232;
            --x-text:#e9edef; --x-muted:#9aa6ad; --x-dim:#6b7479;
            --x-ease:cubic-bezier(0.16,1,0.3,1);
            position:absolute; top:0; right:0; bottom:0; left:0; z-index:180; display:none;
            background:var(--x-window); color:var(--x-text);
            font-family:inherit; -webkit-font-smoothing:antialiased;
        }
        #${PANEL_ID}.open { display:flex; animation:wlx-fade 180ms var(--x-ease); }
        @keyframes wlx-fade { from{opacity:0} to{opacity:1} }
        #${PANEL_ID} *, #${PANEL_ID} *::before, #${PANEL_ID} *::after { box-sizing:border-box; }
        #${PANEL_ID} button { font-family:inherit; }

        /* ---------- sidebar ---------- */
        #${PANEL_ID} .wlx-side {
            width:320px; flex:0 0 320px; display:flex; flex-direction:column;
            background:var(--x-panel); border-right:1px solid var(--x-line);
        }
        #${PANEL_ID} .wlx-side-head { padding:18px 18px 14px; display:flex; align-items:center; gap:12px; }
        #${PANEL_ID} .wlx-mark {
            width:40px; height:40px; flex:0 0 40px; border-radius:12px; display:flex; align-items:center; justify-content:center;
            color:#04130b; background:linear-gradient(145deg,var(--x-green),var(--x-green-deep));
            box-shadow:0 4px 14px rgba(37,211,102,.28);
        }
        #${PANEL_ID} .wlx-brand { flex:1 1 auto; min-width:0; }
        #${PANEL_ID} .wlx-brand b { display:block; font-size:15px; font-weight:600; line-height:1.2; }
        #${PANEL_ID} .wlx-brand small { display:block; font-size:12px; color:var(--x-muted); margin-top:1px; }

        #${PANEL_ID} .wlx-toggle {
            flex:0 0 auto; width:42px; height:24px; border-radius:999px; border:0; padding:0; cursor:pointer;
            background:var(--x-line-2); position:relative; transition:background-color 160ms var(--x-ease);
        }
        #${PANEL_ID} .wlx-toggle.on { background:var(--x-green-deep); }
        #${PANEL_ID} .wlx-toggle__knob {
            position:absolute; top:3px; left:3px; width:18px; height:18px; border-radius:999px; background:#fff;
            transition:transform 160ms var(--x-ease); box-shadow:0 1px 3px rgba(0,0,0,.4);
        }
        #${PANEL_ID} .wlx-toggle.on .wlx-toggle__knob { transform:translateX(18px); }

        #${PANEL_ID} .wlx-search { margin:0 16px 10px; position:relative; }
        #${PANEL_ID} .wlx-search svg { position:absolute; left:11px; top:50%; transform:translateY(-50%); color:var(--x-dim); }
        #${PANEL_ID} .wlx-search input {
            width:100%; height:38px; padding:0 12px 0 36px; border-radius:10px; border:1px solid transparent;
            background:var(--x-inset); color:var(--x-text); font-size:13.5px; outline:none;
            transition:border-color 140ms var(--x-ease), background-color 140ms var(--x-ease);
        }
        #${PANEL_ID} .wlx-search input::placeholder { color:var(--x-dim); }
        #${PANEL_ID} .wlx-search input:focus { border-color:var(--x-green-deep); background:var(--x-window); }

        #${PANEL_ID} .wlx-menu { flex:1 1 auto; overflow-y:auto; padding:4px 10px 10px; }
        #${PANEL_ID} .wlx-menu-group { margin:10px 8px 4px; font-size:11px; font-weight:700; letter-spacing:.06em; text-transform:uppercase; color:var(--x-dim); }
        #${PANEL_ID} .wlx-item {
            width:100%; display:flex; align-items:center; gap:12px; padding:9px 10px; margin:2px 0;
            border:0; border-radius:10px; background:transparent; color:var(--x-muted); cursor:pointer;
            font-size:13.5px; font-weight:500; text-align:left; transition:background-color 130ms var(--x-ease), color 130ms var(--x-ease);
        }
        #${PANEL_ID} .wlx-item svg { flex:0 0 18px; color:var(--x-dim); transition:color 130ms var(--x-ease); }
        #${PANEL_ID} .wlx-item span { flex:1 1 auto; }
        #${PANEL_ID} .wlx-item:hover { background:var(--x-hover); color:var(--x-text); }
        #${PANEL_ID} .wlx-item:hover svg { color:var(--x-muted); }
        #${PANEL_ID} .wlx-item.active { background:var(--x-card); color:var(--x-text); }
        #${PANEL_ID} .wlx-item.active svg { color:var(--x-green); }
        #${PANEL_ID} .wlx-item.danger:hover { background:color-mix(in srgb,var(--x-red) 16%,transparent); color:var(--x-red); }
        #${PANEL_ID} .wlx-item.danger:hover svg { color:var(--x-red); }

        #${PANEL_ID} .wlx-side-foot {
            margin:8px 12px 14px; padding:12px; border-radius:12px; background:var(--x-inset);
            display:flex; align-items:center; gap:10px;
        }
        #${PANEL_ID} .wlx-side-foot svg { flex:0 0 auto; color:var(--x-green); }
        #${PANEL_ID} .wlx-side-foot b { display:block; font-size:12.5px; font-weight:600; }
        #${PANEL_ID} .wlx-side-foot small { display:block; font-size:11.5px; color:var(--x-muted); margin-top:1px; }

        /* ---------- main ---------- */
        #${PANEL_ID} .wlx-main { flex:1 1 auto; min-width:0; display:flex; flex-direction:column; }
        #${PANEL_ID} .wlx-main-head {
            flex:0 0 auto; padding:18px 26px; border-bottom:1px solid var(--x-line);
            display:flex; align-items:center; gap:14px;
        }
        #${PANEL_ID} .wlx-burger { display:none; width:38px; height:38px; border:0; border-radius:10px; background:var(--x-card); color:var(--x-text); cursor:pointer; align-items:center; justify-content:center; }
        #${PANEL_ID} .wlx-head-text { flex:1 1 auto; min-width:0; }
        #${PANEL_ID} .wlx-head-text h2 { margin:0; font-size:19px; font-weight:600; }
        #${PANEL_ID} .wlx-head-text p { margin:2px 0 0; font-size:13px; color:var(--x-muted); }
        #${PANEL_ID} .wlx-close {
            width:38px; height:38px; flex:0 0 38px; border:0; border-radius:10px; cursor:pointer;
            background:var(--x-card); color:var(--x-muted); display:flex; align-items:center; justify-content:center;
            transition:background-color 130ms var(--x-ease), color 130ms var(--x-ease);
        }
        #${PANEL_ID} .wlx-close:hover { background:var(--x-hover); color:var(--x-text); }

        #${PANEL_ID} .wlx-body { flex:1 1 auto; overflow-y:auto; padding:24px 26px 40px; }
        #${PANEL_ID} .wlx-body::-webkit-scrollbar { width:9px; }
        #${PANEL_ID} .wlx-body::-webkit-scrollbar-thumb { background:rgba(255,255,255,.1); border-radius:6px; }
        #${PANEL_ID} .wlx-wrap { max-width:760px; margin:0 auto; }

        /* cards / primitives */
        #${PANEL_ID} .wlx-card { background:var(--x-card); border:1px solid var(--x-line); border-radius:16px; padding:18px; }
        #${PANEL_ID} .wlx-card + .wlx-card, #${PANEL_ID} .wlx-block + .wlx-block { margin-top:16px; }
        #${PANEL_ID} .wlx-h3 { margin:0 0 4px; font-size:14px; font-weight:600; }
        #${PANEL_ID} .wlx-sub { margin:0; font-size:13px; color:var(--x-muted); line-height:1.5; }
        #${PANEL_ID} .wlx-block-title { margin:22px 2px 12px; font-size:12px; font-weight:700; letter-spacing:.05em; text-transform:uppercase; color:var(--x-dim); }

        #${PANEL_ID} .wlx-stats { display:grid; grid-template-columns:repeat(3,1fr); gap:14px; }
        #${PANEL_ID} .wlx-stat { background:var(--x-card); border:1px solid var(--x-line); border-radius:16px; padding:16px 18px; }
        #${PANEL_ID} .wlx-stat__n { font-size:28px; font-weight:700; line-height:1; font-variant-numeric:tabular-nums; }
        #${PANEL_ID} .wlx-stat__l { margin-top:6px; font-size:12.5px; color:var(--x-muted); }
        #${PANEL_ID} .wlx-stat.edited .wlx-stat__n { color:var(--x-amber); }
        #${PANEL_ID} .wlx-stat.deleted .wlx-stat__n { color:var(--x-red); }

        #${PANEL_ID} .wlx-banner {
            display:flex; align-items:flex-start; gap:14px; padding:16px 18px; border-radius:16px;
            background:linear-gradient(120deg,color-mix(in srgb,var(--x-green-deep) 18%,var(--x-card)),var(--x-card));
            border:1px solid color-mix(in srgb,var(--x-green) 22%,var(--x-line));
        }
        #${PANEL_ID} .wlx-banner.warn { background:linear-gradient(120deg,color-mix(in srgb,var(--x-amber) 16%,var(--x-card)),var(--x-card)); border-color:color-mix(in srgb,var(--x-amber) 26%,var(--x-line)); }
        #${PANEL_ID} .wlx-banner__icon { width:38px; height:38px; flex:0 0 38px; border-radius:11px; display:flex; align-items:center; justify-content:center; background:rgba(0,0,0,.25); color:var(--x-green); }
        #${PANEL_ID} .wlx-banner.warn .wlx-banner__icon { color:var(--x-amber); }
        #${PANEL_ID} .wlx-banner b { font-size:14px; font-weight:600; }
        #${PANEL_ID} .wlx-banner p { margin:3px 0 0; font-size:13px; color:var(--x-muted); line-height:1.5; }

        #${PANEL_ID} .wlx-row { display:flex; align-items:center; gap:14px; padding:14px 2px; }
        #${PANEL_ID} .wlx-row + .wlx-row { border-top:1px solid var(--x-line); }
        #${PANEL_ID} .wlx-row__main { flex:1 1 auto; min-width:0; }
        #${PANEL_ID} .wlx-row__main b { display:block; font-size:13.5px; font-weight:600; }
        #${PANEL_ID} .wlx-row__main span { display:block; font-size:12.5px; color:var(--x-muted); margin-top:2px; overflow-wrap:anywhere; }

        #${PANEL_ID} .wlx-tag { display:inline-flex; align-items:center; gap:5px; padding:3px 9px; border-radius:999px; font-size:11px; font-weight:600; }
        #${PANEL_ID} .wlx-tag.edited { color:var(--x-amber); background:color-mix(in srgb,var(--x-amber) 16%,transparent); }
        #${PANEL_ID} .wlx-tag.deleted { color:var(--x-red); background:color-mix(in srgb,var(--x-red) 16%,transparent); }
        #${PANEL_ID} .wlx-tag.live { color:var(--x-green); background:color-mix(in srgb,var(--x-green) 16%,transparent); }

        #${PANEL_ID} .wlx-btn {
            display:inline-flex; align-items:center; justify-content:center; gap:8px; height:40px; padding:0 18px;
            border:1px solid transparent; border-radius:10px; font-size:13.5px; font-weight:600; cursor:pointer;
            transition:transform 120ms var(--x-ease), background-color 130ms var(--x-ease), border-color 130ms var(--x-ease);
        }
        #${PANEL_ID} .wlx-btn:active { transform:translateY(1px); }
        #${PANEL_ID} .wlx-btn.primary { background:var(--x-green-deep); color:#04130b; }
        #${PANEL_ID} .wlx-btn.primary:hover { background:var(--x-green); }
        #${PANEL_ID} .wlx-btn.ghost { background:transparent; border-color:var(--x-line-2); color:var(--x-text); }
        #${PANEL_ID} .wlx-btn.ghost:hover { background:var(--x-hover); }
        #${PANEL_ID} .wlx-btn.danger { background:transparent; border-color:color-mix(in srgb,var(--x-red) 50%,transparent); color:var(--x-red); }
        #${PANEL_ID} .wlx-btn.danger:hover { background:color-mix(in srgb,var(--x-red) 14%,transparent); }
        #${PANEL_ID} .wlx-actions { display:flex; flex-wrap:wrap; gap:12px; }

        /* captured list */
        #${PANEL_ID} .wlx-toolbar { display:flex; align-items:center; gap:10px; flex-wrap:wrap; margin-bottom:14px; }
        #${PANEL_ID} .wlx-chip {
            height:32px; padding:0 14px; border-radius:999px; border:1px solid var(--x-line-2); background:transparent;
            color:var(--x-muted); font-size:12.5px; font-weight:600; cursor:pointer; transition:all 130ms var(--x-ease);
        }
        #${PANEL_ID} .wlx-chip.active { background:var(--x-card); border-color:transparent; color:var(--x-text); }
        #${PANEL_ID} .wlx-msg { background:var(--x-card); border:1px solid var(--x-line); border-radius:14px; margin-bottom:10px; overflow:hidden; }
        #${PANEL_ID} .wlx-msg__head { width:100%; display:flex; align-items:center; gap:12px; padding:14px 16px; border:0; background:transparent; color:var(--x-text); cursor:pointer; text-align:left; }
        #${PANEL_ID} .wlx-msg__head:hover { background:var(--x-hover); }
        #${PANEL_ID} .wlx-msg__main { flex:1 1 auto; min-width:0; }
        #${PANEL_ID} .wlx-msg__main b { display:block; font-size:13.5px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
        #${PANEL_ID} .wlx-msg__main span { display:block; font-size:12px; color:var(--x-muted); margin-top:2px; }
        #${PANEL_ID} .wlx-msg__chev { flex:0 0 auto; color:var(--x-dim); transition:transform 200ms var(--x-ease); }
        #${PANEL_ID} .wlx-msg.open .wlx-msg__chev { transform:rotate(90deg); }
        #${PANEL_ID} .wlx-msg__body { display:grid; grid-template-rows:0fr; transition:grid-template-rows 220ms var(--x-ease); }
        #${PANEL_ID} .wlx-msg.open .wlx-msg__body { grid-template-rows:1fr; }
        #${PANEL_ID} .wlx-msg__inner { overflow:hidden; }
        #${PANEL_ID} .wlx-ver { padding:10px 16px; border-top:1px solid var(--x-line); }
        #${PANEL_ID} .wlx-ver__head { display:flex; align-items:center; justify-content:space-between; gap:8px; }
        #${PANEL_ID} .wlx-ver__label { font-size:11.5px; font-weight:700; color:var(--x-green); }
        #${PANEL_ID} .wlx-ver.danger .wlx-ver__label { color:var(--x-red); }
        #${PANEL_ID} .wlx-ver.now .wlx-ver__label { color:var(--x-muted); }
        #${PANEL_ID} .wlx-ver__time { font-size:11px; color:var(--x-dim); font-variant-numeric:tabular-nums; }
        #${PANEL_ID} .wlx-ver__text { margin-top:5px; font-size:13.5px; line-height:1.45; overflow-wrap:anywhere; color:var(--x-text); }
        #${PANEL_ID} .wlx-ver.now .wlx-ver__text { color:var(--x-muted); }
        #${PANEL_ID} .wlx-copy { border:0; background:transparent; color:var(--x-dim); cursor:pointer; padding:4px; border-radius:7px; display:inline-flex; }
        #${PANEL_ID} .wlx-copy:hover { color:var(--x-text); background:var(--x-hover); }
        #${PANEL_ID} .wlx-copy.copied { color:var(--x-green); }

        /* inputs / meter / options */
        #${PANEL_ID} .wlx-field { margin-top:14px; }
        #${PANEL_ID} .wlx-label { display:block; font-size:12.5px; font-weight:600; color:var(--x-muted); margin-bottom:6px; }
        #${PANEL_ID} .wlx-inwrap { position:relative; }
        #${PANEL_ID} .wlx-input {
            width:100%; height:42px; padding:0 42px 0 14px; border-radius:10px; border:1px solid var(--x-line-2);
            background:var(--x-inset); color:var(--x-text); font-size:14px; outline:none; transition:border-color 140ms var(--x-ease);
        }
        #${PANEL_ID} .wlx-input:focus { border-color:var(--x-green-deep); }
        #${PANEL_ID} .wlx-eye { position:absolute; right:6px; top:50%; transform:translateY(-50%); border:0; background:transparent; color:var(--x-dim); cursor:pointer; padding:6px; border-radius:8px; }
        #${PANEL_ID} .wlx-eye:hover { color:var(--x-text); }
        #${PANEL_ID} .wlx-meter { height:6px; border-radius:999px; background:var(--x-line-2); margin-top:10px; overflow:hidden; }
        #${PANEL_ID} .wlx-meter__bar { height:100%; width:0; border-radius:999px; background:var(--x-red); transition:width 220ms var(--x-ease), background-color 220ms var(--x-ease); }
        #${PANEL_ID} .wlx-meter__txt { margin-top:6px; font-size:12px; color:var(--x-muted); }

        #${PANEL_ID} .wlx-opt { width:100%; display:flex; align-items:center; gap:12px; padding:14px; border:1px solid var(--x-line-2); border-radius:12px; background:var(--x-inset); color:var(--x-text); cursor:pointer; text-align:left; font:inherit; margin-bottom:10px; transition:border-color 130ms var(--x-ease); }
        #${PANEL_ID} .wlx-opt.active { border-color:var(--x-green-deep); }
        #${PANEL_ID} .wlx-opt__radio { width:18px; height:18px; flex:0 0 18px; border-radius:999px; border:2px solid var(--x-line-2); position:relative; }
        #${PANEL_ID} .wlx-opt.active .wlx-opt__radio { border-color:var(--x-green); }
        #${PANEL_ID} .wlx-opt.active .wlx-opt__radio::after { content:""; position:absolute; inset:3px; border-radius:999px; background:var(--x-green); }
        #${PANEL_ID} .wlx-opt__main b { display:block; font-size:13.5px; font-weight:600; }
        #${PANEL_ID} .wlx-opt__main span { display:block; font-size:12px; color:var(--x-muted); margin-top:2px; }
        #${PANEL_ID} .wlx-drop { width:100%; border:1.5px dashed var(--x-line-2); border-radius:14px; background:var(--x-inset); color:var(--x-muted); padding:26px; text-align:center; cursor:pointer; font:inherit; transition:border-color 130ms var(--x-ease), color 130ms var(--x-ease); }
        #${PANEL_ID} .wlx-drop:hover, #${PANEL_ID} .wlx-drop.drag { border-color:var(--x-green-deep); color:var(--x-text); }

        /* checklist (about/safety) */
        #${PANEL_ID} .wlx-check { display:flex; gap:12px; padding:10px 2px; }
        #${PANEL_ID} .wlx-check + .wlx-check { border-top:1px solid var(--x-line); }
        #${PANEL_ID} .wlx-check svg { flex:0 0 auto; color:var(--x-green); margin-top:1px; }
        #${PANEL_ID} .wlx-check b { display:block; font-size:13.5px; font-weight:600; }
        #${PANEL_ID} .wlx-check span { display:block; font-size:12.5px; color:var(--x-muted); margin-top:2px; line-height:1.45; }

        #${PANEL_ID} .wlx-empty { text-align:center; padding:48px 20px; color:var(--x-muted); }
        #${PANEL_ID} .wlx-empty svg { color:var(--x-dim); margin-bottom:10px; }
        #${PANEL_ID} .wlx-empty b { display:block; font-size:15px; color:var(--x-text); }
        #${PANEL_ID} .wlx-empty p { margin:6px auto 0; font-size:13px; max-width:340px; line-height:1.5; }
        #${PANEL_ID} .wlx-skel { height:60px; border-radius:14px; margin-bottom:12px; background:linear-gradient(90deg,rgba(255,255,255,.04) 25%,rgba(255,255,255,.08) 37%,rgba(255,255,255,.04) 63%); background-size:400% 100%; animation:wl-shimmer 1.3s ease-in-out infinite; }

        /* hero (about) */
        #${PANEL_ID} .wlx-hero { text-align:center; padding:18px 0 8px; }
        #${PANEL_ID} .wlx-hero .wlx-mark { width:64px; height:64px; flex:0 0 64px; border-radius:20px; margin:0 auto 14px; }
        #${PANEL_ID} .wlx-hero h1 { margin:0; font-size:24px; font-weight:700; }
        #${PANEL_ID} .wlx-hero p { margin:6px 0 0; font-size:13.5px; color:var(--x-muted); }

        /* scrim + modal */
        #${PANEL_ID} .wlx-scrim { position:absolute; inset:0; z-index:60; display:none; align-items:center; justify-content:center; background:rgba(0,0,0,.55); padding:24px; }
        #${PANEL_ID} .wlx-scrim.open { display:flex; animation:wlx-fade 140ms var(--x-ease); }
        #${PANEL_ID} .wlx-modal { width:min(420px,100%); background:var(--x-panel); border:1px solid var(--x-line-2); border-radius:18px; padding:24px; box-shadow:0 30px 80px rgba(0,0,0,.5); }
        #${PANEL_ID} .wlx-modal__icon { width:48px; height:48px; border-radius:14px; display:flex; align-items:center; justify-content:center; background:color-mix(in srgb,var(--x-red) 16%,transparent); color:var(--x-red); margin-bottom:14px; }
        #${PANEL_ID} .wlx-modal h3 { margin:0 0 6px; font-size:18px; font-weight:700; }
        #${PANEL_ID} .wlx-modal p { margin:0; font-size:13.5px; color:var(--x-muted); line-height:1.55; }
        #${PANEL_ID} .wlx-modal__foot { display:flex; gap:10px; justify-content:flex-end; margin-top:20px; }

        /* toasts */
        #${PANEL_ID} .wlx-toasts { position:absolute; bottom:20px; left:50%; transform:translateX(-50%); z-index:80; display:flex; flex-direction:column; gap:8px; align-items:center; pointer-events:none; }
        #${PANEL_ID} .wlx-toast { display:flex; align-items:center; gap:9px; padding:11px 16px; border-radius:11px; background:var(--x-hover); border:1px solid var(--x-line-2); color:var(--x-text); font-size:13px; font-weight:500; box-shadow:0 10px 30px rgba(0,0,0,.4); animation:wlx-toast-in 200ms var(--x-ease); }
        #${PANEL_ID} .wlx-toast svg { flex:0 0 auto; color:var(--x-green); }
        #${PANEL_ID} .wlx-toast.err svg { color:var(--x-red); }
        @keyframes wlx-toast-in { from{opacity:0; transform:translateY(8px)} to{opacity:1; transform:translateY(0)} }

        /* ---------- responsive (panel-width driven via .is-narrow / .is-tight) ---------- */
        #${PANEL_ID}.is-narrow .wlx-side {
            position:absolute; top:0; bottom:0; left:0; z-index:50; width:300px; flex-basis:300px;
            transform:translateX(-100%); transition:transform 220ms var(--x-ease); box-shadow:20px 0 60px rgba(0,0,0,.5);
        }
        #${PANEL_ID}.is-narrow.nav-open .wlx-side { transform:translateX(0); }
        #${PANEL_ID}.is-narrow .wlx-burger { display:inline-flex; }
        #${PANEL_ID}.is-narrow .wlx-navscrim { position:absolute; inset:0; z-index:40; background:rgba(0,0,0,.5); display:none; }
        #${PANEL_ID}.is-narrow.nav-open .wlx-navscrim { display:block; }
        #${PANEL_ID}.is-tight .wlx-stats { grid-template-columns:1fr; }
        #${PANEL_ID}.is-tight .wlx-body { padding:18px 16px 32px; }
        #${PANEL_ID}.is-tight .wlx-main-head { padding:14px 16px; }

        @media (prefers-reduced-motion: reduce) {
            #${PANEL_ID}, #${PANEL_ID} * { animation:none !important; transition:none !important; }
        }
        `;
    }

    function railLeftOffset(container) {
        // Keep WhatsApp's real rail (with our Rewind button) visible: start the
        // panel at the left edge of the chat-list pane, which sits right of the rail.
        const cRect = container.getBoundingClientRect();
        const pane = document.querySelector("#pane-side") || document.querySelector("[data-testid='chatlist-panel']");
        if (pane) {
            const off = pane.getBoundingClientRect().left - cRect.left;
            if (off > 16 && off < 160) return off;
        }
        const footer = document.querySelector('[data-testid="navbar-footer-section"]');
        const rail = footer?.closest("header") || footer?.parentElement;
        if (rail) {
            const w = rail.getBoundingClientRect().width;
            if (w > 16 && w < 160) return w;
        }
        return 76;
    }

    function applyPanelMetrics(panel) {
        const container = appContainer();
        if (!container) return;
        panel.style.left = `${railLeftOffset(container)}px`;
        const w = panel.getBoundingClientRect().width;
        panel.classList.toggle("is-narrow", w < 780);
        panel.classList.toggle("is-tight", w < 560);
        if (w >= 780) panel.classList.remove("nav-open");
    }

    function panelToast(message, type) {
        const panel = document.getElementById(PANEL_ID);
        if (!panel) return;
        const host = panel.querySelector(".wlx-toasts");
        if (!host) return;
        const t = document.createElement("div");
        t.className = `wlx-toast${type === "err" ? " err" : ""}`;
        t.innerHTML = `${svg(type === "err" ? "close" : "check", 16)}<span>${escapeHtml(message)}</span>`;
        host.appendChild(t);
        window.setTimeout(() => {
            t.style.transition = "opacity 200ms";
            t.style.opacity = "0";
            window.setTimeout(() => t.remove(), 220);
        }, 2600);
    }

    function panelConfirm({ title, body, confirmLabel, requireText, onConfirm }) {
        const panel = document.getElementById(PANEL_ID);
        if (!panel) return;
        const scrim = panel.querySelector(".wlx-scrim");
        scrim.innerHTML = "";
        const modal = document.createElement("div");
        modal.className = "wlx-modal";
        modal.setAttribute("role", "dialog");
        modal.setAttribute("aria-modal", "true");
        let inputHtml = "";
        if (requireText) {
            inputHtml = `<div class="wlx-field"><input class="wlx-input" style="padding-right:14px" type="text" placeholder="Type ${escapeHtml(requireText)} to confirm" aria-label="Confirmation" /></div>`;
        }
        modal.innerHTML =
            `<div class="wlx-modal__icon">${svg("trash", 22)}</div>` +
            `<h3>${escapeHtml(title)}</h3>` +
            `<p>${body}</p>` +
            inputHtml +
            `<div class="wlx-modal__foot">` +
            `<button class="wlx-btn ghost" data-role="cancel">Cancel</button>` +
            `<button class="wlx-btn danger" data-role="confirm"${requireText ? " disabled" : ""}>${escapeHtml(confirmLabel || "Confirm")}</button>` +
            `</div>`;
        scrim.appendChild(modal);
        scrim.classList.add("open");

        const confirmBtn = modal.querySelector('[data-role="confirm"]');
        const close = () => { scrim.classList.remove("open"); scrim.innerHTML = ""; };
        if (requireText) {
            const input = modal.querySelector(".wlx-input");
            input.addEventListener("input", () => {
                confirmBtn.disabled = input.value.trim().toUpperCase() !== requireText.toUpperCase();
            });
            window.setTimeout(() => input.focus(), 30);
        }
        modal.querySelector('[data-role="cancel"]').addEventListener("click", close);
        scrim.addEventListener("click", (e) => { if (e.target === scrim) close(); }, { once: true });
        confirmBtn.addEventListener("click", () => { close(); onConfirm?.(); });
    }

    function panelCopy(text, btn) {
        const restore = () => { btn.classList.remove("copied"); btn.innerHTML = svg("copy", 15); };
        const done = () => { btn.classList.add("copied"); btn.innerHTML = svg("check", 15); window.clearTimeout(btn._t); btn._t = window.setTimeout(restore, COPY_FEEDBACK_MS); };
        if (navigator.clipboard?.writeText) {
            navigator.clipboard.writeText(text).then(done).catch(() => panelToast("Couldn't copy", "err"));
        } else {
            const ta = document.createElement("textarea"); ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
            document.body.appendChild(ta); ta.select();
            try { document.execCommand("copy"); done(); } catch (_) { panelToast("Couldn't copy", "err"); }
            ta.remove();
        }
    }

    /* ---------- section renderers (return HTML strings) ---------- */

    function statusTag(status) {
        if (status === "deleted") return `<span class="wlx-tag deleted">Deleted</span>`;
        if (status === "edited_then_deleted") return `<span class="wlx-tag deleted">Edited · Deleted</span>`;
        if (status === "edited") return `<span class="wlx-tag edited">Edited</span>`;
        return `<span class="wlx-tag live">Live</span>`;
    }

    function shortChat(id) {
        const raw = String(id || "");
        const base = raw.split("@")[0] || raw;
        return base.length > 22 ? base.slice(0, 22) + "…" : base || "Unknown chat";
    }

    function previewText(msg) {
        const t = (msg.current_text || "").trim();
        if (t) return t;
        if (String(msg.status).includes("deleted")) return "(message removed)";
        return "(no text captured)";
    }

    function renderHome() {
        const o = panelState.overview;
        if (!o) return `<div class="wlx-wrap"><div class="wlx-skel"></div><div class="wlx-skel"></div><div class="wlx-skel"></div></div>`;
        const recent = (o.recent || []).slice(0, 6);
        const recentHtml = recent.length
            ? recent.map((m) =>
                `<div class="wlx-row"><div class="wlx-row__main"><b>${escapeHtml(shortChat(m.chat_id))}</b><span>${escapeHtml(previewText(m))}</span></div>${statusTag(m.status)}</div>`
              ).join("")
            : `<div class="wlx-empty" style="padding:24px"><b>Nothing changed yet</b><p>Edited and deleted messages will appear here as they happen.</p></div>`;
        return `
        <div class="wlx-wrap">
            <div class="wlx-banner">
                <div class="wlx-banner__icon">${svg("shield", 20)}</div>
                <div><b>Capture is ${panelState.enabled ? "active" : "paused"}</b><p>Rewind keeps a private, encrypted copy of edits and deletions on this PC — nothing leaves your device.</p></div>
            </div>
            <div class="wlx-block-title">At a glance</div>
            <div class="wlx-stats">
                <div class="wlx-stat"><div class="wlx-stat__n">${o.captured}</div><div class="wlx-stat__l">Messages captured</div></div>
                <div class="wlx-stat edited"><div class="wlx-stat__n">${o.edited}</div><div class="wlx-stat__l">Edited</div></div>
                <div class="wlx-stat deleted"><div class="wlx-stat__n">${o.deleted}</div><div class="wlx-stat__l">Deleted</div></div>
            </div>
            <div class="wlx-block-title">Recent activity</div>
            <div class="wlx-card" style="padding:6px 18px">${recentHtml}</div>
            <div class="wlx-block-title">Quick actions</div>
            <div class="wlx-actions">
                <button class="wlx-btn primary" data-go="captured">${svg("stack", 16)}<span>View all messages</span></button>
                <button class="wlx-btn ghost" data-go="connections">${svg("plug", 16)}<span>Connection status</span></button>
                <button class="wlx-btn ghost" data-go="importexport">${svg("swap", 16)}<span>Export backup</span></button>
            </div>
        </div>`;
    }

    function renderConnections() {
        const connected = !!panelState.overview;
        return `
        <div class="wlx-wrap">
            <div class="wlx-banner${connected ? "" : " warn"}">
                <div class="wlx-banner__icon">${svg(connected ? "check" : "plug", 20)}</div>
                <div><b>${connected ? "Connected to WhatsApp" : "Waiting for WhatsApp"}</b><p>${connected ? "The local bridge is attached and capturing message changes in real time." : "Keep WhatsApp Desktop open — Rewind will attach automatically."}</p></div>
            </div>
            <div class="wlx-block-title">Bridge</div>
            <div class="wlx-card" style="padding:6px 18px">
                <div class="wlx-row"><div class="wlx-row__main"><b>Native bridge</b><span>Local CDP channel between Rewind and WhatsApp Desktop</span></div>${connected ? `<span class="wlx-tag live">Online</span>` : `<span class="wlx-tag deleted">Offline</span>`}</div>
                <div class="wlx-row"><div class="wlx-row__main"><b>Storage</b><span>SQLCipher-encrypted SQLite vault on this PC</span></div><span class="wlx-tag live">Encrypted</span></div>
                <div class="wlx-row"><div class="wlx-row__main"><b>Capture</b><span>Edits &amp; deletions are recorded as they arrive</span></div><span class="wlx-tag ${panelState.enabled ? "live" : "edited"}">${panelState.enabled ? "Active" : "Paused"}</span></div>
            </div>
            <div class="wlx-block-title">Safety</div>
            <div class="wlx-card">
                <div class="wlx-check">${svg("check", 18)}<div><b>WhatsApp is never modified</b><span>Rewind only reads message events — it never patches the app, injects DLLs, or touches WhatsApp's own database.</span></div></div>
                <div class="wlx-check">${svg("check", 18)}<div><b>No media is stored</b><span>Only message text and timestamps are kept. Photos, voice notes and files are ignored.</span></div></div>
            </div>
        </div>`;
    }

    function buildVersions(msg) {
        // newest first: current/deleted state, then prior edits (newest → oldest)
        const out = [];
        const deleted = String(msg.status).includes("deleted");
        out.push({
            label: deleted ? "Deleted message" : "Current",
            time: formatStampAt(msg.updated_at),
            text: previewText(msg),
            tone: deleted ? "danger" : "now",
        });
        const edits = (msg.edits || []).slice().sort((a, b) => (b.version || 0) - (a.version || 0));
        edits.forEach((e, i) => {
            const oldest = i === edits.length - 1;
            out.push({
                label: oldest ? "Original" : "Earlier version",
                time: formatStampAt(e.edited_at),
                text: e.text || "—",
                tone: "accent",
            });
        });
        return out;
    }

    function renderCaptured() {
        const o = panelState.overview;
        if (!o) return `<div class="wlx-wrap"><div class="wlx-skel"></div><div class="wlx-skel"></div></div>`;
        const chips = ["all", "edited", "deleted"].map((f) =>
            `<button class="wlx-chip${panelState.filter === f ? " active" : ""}" data-filter="${f}">${f === "all" ? "All" : f === "edited" ? "Edited" : "Deleted"}</button>`
        ).join("");
        let list = (o.recent || []);
        if (panelState.filter === "edited") list = list.filter((m) => m.status === "edited" || m.status === "edited_then_deleted");
        if (panelState.filter === "deleted") list = list.filter((m) => String(m.status).includes("deleted"));
        const q = panelState.search.trim().toLowerCase();
        if (q) list = list.filter((m) => (m.current_text || "").toLowerCase().includes(q) || (m.chat_id || "").toLowerCase().includes(q));

        const body = list.length ? list.map((m, idx) => {
            const vers = buildVersions(m).map((v) =>
                `<div class="wlx-ver ${v.tone === "danger" ? "danger" : v.tone === "now" ? "now" : ""}">
                    <div class="wlx-ver__head"><span class="wlx-ver__label">${escapeHtml(v.label)}</span><span class="wlx-ver__time">${escapeHtml(v.time)}</span></div>
                    <div class="wlx-ver__text">${escapeHtml(v.text)}</div>
                 </div>`
            ).join("");
            return `<div class="wlx-msg" data-msg="${idx}">
                <button class="wlx-msg__head" data-toggle="${idx}">
                    <div class="wlx-msg__main"><b>${escapeHtml(shortChat(m.chat_id))}</b><span>${escapeHtml(previewText(m))}</span></div>
                    ${statusTag(m.status)}
                    <span class="wlx-msg__chev">${svg("chevron-right", 18)}</span>
                </button>
                <div class="wlx-msg__body"><div class="wlx-msg__inner">${vers}</div></div>
            </div>`;
        }).join("") : `<div class="wlx-empty">${svg("stack", 34)}<b>No matching messages</b><p>${q || panelState.filter !== "all" ? "Try a different filter or search term." : "Edited and deleted messages will collect here automatically."}</p></div>`;

        return `
        <div class="wlx-wrap">
            <div class="wlx-toolbar">
                <div class="wlx-search" style="flex:1 1 220px; margin:0">${svg("search", 16)}<input type="text" data-capsearch placeholder="Search captured messages" value="${escapeHtml(panelState.search)}" /></div>
                ${chips}
            </div>
            ${body}
        </div>`;
    }

    function passkeyStrength(value) {
        let s = 0;
        if (value.length >= 8) s++;
        if (value.length >= 12) s++;
        if (/[A-Z]/.test(value) && /[a-z]/.test(value)) s++;
        if (/\d/.test(value)) s++;
        if (/[^A-Za-z0-9]/.test(value)) s++;
        return Math.min(s, 4);
    }

    function renderPasskey() {
        return `
        <div class="wlx-wrap">
            <div class="wlx-banner">
                <div class="wlx-banner__icon">${svg("lock", 20)}</div>
                <div><b>Vault is encrypted</b><p>Your history is sealed with SQLCipher (AES-256). The passkey lives only on this PC and is never sent anywhere.</p></div>
            </div>
            <div class="wlx-block-title">Change passkey</div>
            <div class="wlx-card">
                <p class="wlx-sub">Rotating the passkey re-encrypts the local vault. Keep it somewhere safe — it cannot be recovered if lost.</p>
                <div class="wlx-field"><label class="wlx-label">Current passkey</label><div class="wlx-inwrap"><input class="wlx-input" type="password" data-pk="current" autocomplete="off" /><button class="wlx-eye" data-eye="current" aria-label="Show passkey">${svg("key", 18)}</button></div></div>
                <div class="wlx-field"><label class="wlx-label">New passkey</label><div class="wlx-inwrap"><input class="wlx-input" type="password" data-pk="new" autocomplete="off" /><button class="wlx-eye" data-eye="new" aria-label="Show passkey">${svg("key", 18)}</button></div>
                    <div class="wlx-meter"><div class="wlx-meter__bar" data-meter></div></div><div class="wlx-meter__txt" data-meter-txt>Use 12+ characters with a mix of cases, numbers &amp; symbols.</div>
                </div>
                <div class="wlx-actions" style="margin-top:18px"><button class="wlx-btn primary" data-action="rotate-key">${svg("key", 16)}<span>Update passkey</span></button></div>
            </div>
        </div>`;
    }

    function renderImportExport() {
        const fmt = panelState.exportFmt || "encrypted";
        const opt = (id, title, sub) =>
            `<button class="wlx-opt${fmt === id ? " active" : ""}" data-fmt="${id}"><span class="wlx-opt__radio"></span><span class="wlx-opt__main"><b>${title}</b><span>${sub}</span></span></button>`;
        return `
        <div class="wlx-wrap">
            <div class="wlx-block-title">Export</div>
            <div class="wlx-card">
                <p class="wlx-sub" style="margin-bottom:14px">Save a copy of your captured history. Encrypted backups keep the same protection as the live vault.</p>
                ${opt("encrypted", "Encrypted backup (.db)", "Recommended — portable and still locked with your passkey")}
                ${opt("json", "Readable export (.json)", "Plain text — anyone with the file can read it")}
                <div class="wlx-actions" style="margin-top:6px"><button class="wlx-btn primary" data-action="export">${svg("download", 16)}<span>Export now</span></button></div>
            </div>
            <div class="wlx-block-title">Import</div>
            <div class="wlx-card">
                <p class="wlx-sub" style="margin-bottom:14px">Restore history from a previous Rewind backup. Existing records are kept; matching ones are merged.</p>
                <button class="wlx-drop" data-action="import">${svg("upload", 22)}<div style="margin-top:8px">Drop a backup here or click to choose a file</div></button>
            </div>
        </div>`;
    }

    function renderAbout() {
        return `
        <div class="wlx-wrap">
            <div class="wlx-hero">
                <div class="wlx-mark">${svg("rewind", 30)}</div>
                <h1>WhatsApp Rewind</h1>
                <p>A private, local-only record of edited &amp; deleted messages.</p>
            </div>
            <div class="wlx-block-title">How it protects you</div>
            <div class="wlx-card">
                <div class="wlx-check">${svg("shield", 18)}<div><b>Everything stays on this PC</b><span>Your history is stored in an encrypted SQLite vault — no cloud, no servers, no accounts.</span></div></div>
                <div class="wlx-check">${svg("lock", 18)}<div><b>Encrypted at rest</b><span>SQLCipher (AES-256) seals the database with a passkey only you hold.</span></div></div>
                <div class="wlx-check">${svg("check", 18)}<div><b>Hands off WhatsApp</b><span>Rewind never modifies WhatsApp, injects code into it, or stores any media.</span></div></div>
            </div>
            <div class="wlx-block-title">Details</div>
            <div class="wlx-card" style="padding:6px 18px">
                <div class="wlx-row"><div class="wlx-row__main"><b>Storage</b></div><span class="wlx-sub">Encrypted SQLite (SQLCipher)</span></div>
                <div class="wlx-row"><div class="wlx-row__main"><b>Data kept</b></div><span class="wlx-sub">Message text &amp; timestamps only</span></div>
                <div class="wlx-row"><div class="wlx-row__main"><b>Network</b></div><span class="wlx-sub">None — fully offline</span></div>
            </div>
        </div>`;
    }

    function renderDelete() {
        return `
        <div class="wlx-wrap">
            <div class="wlx-banner warn">
                <div class="wlx-banner__icon">${svg("trash", 20)}</div>
                <div><b>This removes your local history</b><p>Deleting clears every captured edit and deletion from this PC. This can't be undone, and it won't affect WhatsApp itself.</p></div>
            </div>
            <div class="wlx-block-title">Danger zone</div>
            <div class="wlx-card">
                <div class="wlx-row" style="padding-top:4px"><div class="wlx-row__main"><b>Clear all captured messages</b><span>Wipe the encrypted vault on this device.</span></div></div>
                <div class="wlx-actions" style="margin-top:14px"><button class="wlx-btn danger" data-action="wipe">${svg("trash", 16)}<span>Delete all data</span></button></div>
            </div>
        </div>`;
    }

    function renderSectionHtml(id) {
        switch (id) {
            case "home": return renderHome();
            case "connections": return renderConnections();
            case "captured": return renderCaptured();
            case "passkey": return renderPasskey();
            case "importexport": return renderImportExport();
            case "about": return renderAbout();
            case "delete": return renderDelete();
            default: return renderHome();
        }
    }

    function panelGo(id) {
        const panel = document.getElementById(PANEL_ID);
        if (!panel) return;
        panelState.section = id;
        const meta = SECTION_META[id] || SECTION_META.home;
        panel.querySelector(".wlx-head-text h2").textContent = meta.title;
        panel.querySelector(".wlx-head-text p").textContent = meta.sub;
        panel.querySelectorAll(".wlx-item").forEach((el) => el.classList.toggle("active", el.dataset.id === id));
        const body = panel.querySelector(".wlx-body");
        body.scrollTop = 0;
        body.innerHTML = renderSectionHtml(id);
        bindSection(panel, id);
        if (panel.classList.contains("is-narrow")) panel.classList.remove("nav-open");
    }

    function bindSection(panel, id) {
        const body = panel.querySelector(".wlx-body");

        body.querySelectorAll("[data-go]").forEach((b) => b.addEventListener("click", () => panelGo(b.dataset.go)));

        if (id === "captured") {
            body.querySelectorAll("[data-toggle]").forEach((b) => b.addEventListener("click", () => {
                b.closest(".wlx-msg").classList.toggle("open");
            }));
            body.querySelectorAll("[data-filter]").forEach((b) => b.addEventListener("click", () => {
                panelState.filter = b.dataset.filter; panelGo("captured");
            }));
            const search = body.querySelector("[data-capsearch]");
            if (search) search.addEventListener("input", () => {
                panelState.search = search.value;
                const pos = search.selectionStart;
                panelGo("captured");
                const again = panel.querySelector("[data-capsearch]");
                if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (_) {} }
            });
        }

        if (id === "passkey") {
            body.querySelectorAll("[data-eye]").forEach((b) => b.addEventListener("click", () => {
                const input = body.querySelector(`[data-pk="${b.dataset.eye}"]`);
                if (input) input.type = input.type === "password" ? "text" : "password";
            }));
            const nw = body.querySelector('[data-pk="new"]');
            if (nw) nw.addEventListener("input", () => {
                const s = passkeyStrength(nw.value);
                const bar = body.querySelector("[data-meter]");
                const txt = body.querySelector("[data-meter-txt]");
                const pct = [6, 30, 55, 78, 100][s];
                const col = ["var(--x-red)", "var(--x-red)", "var(--x-amber)", "var(--x-green)", "var(--x-green)"][s];
                const lbl = ["Too short", "Weak", "Fair", "Strong", "Excellent"][s];
                bar.style.width = pct + "%"; bar.style.background = col;
                txt.textContent = nw.value ? `Passkey strength: ${lbl}` : "Use 12+ characters with a mix of cases, numbers & symbols.";
            });
            const rotate = body.querySelector('[data-action="rotate-key"]');
            if (rotate) rotate.addEventListener("click", () => {
                const cur = body.querySelector('[data-pk="current"]').value;
                const nv = body.querySelector('[data-pk="new"]').value;
                if (!cur || !nv) { panelToast("Enter both passkeys", "err"); return; }
                if (passkeyStrength(nv) < 2) { panelToast("Choose a stronger passkey", "err"); return; }
                panelToast("Passkey rotation runs from the desktop app");
            });
        }

        if (id === "importexport") {
            body.querySelectorAll("[data-fmt]").forEach((b) => b.addEventListener("click", () => {
                panelState.exportFmt = b.dataset.fmt; panelGo("importexport");
            }));
            const exp = body.querySelector('[data-action="export"]');
            if (exp) exp.addEventListener("click", () => {
                if (panelState.exportFmt === "json") {
                    exp.disabled = true;
                    bridgeRequest("export_history").then((data) => {
                        const json = JSON.stringify(data, null, 2);
                        const blob = new Blob([json], { type: "application/json" });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement("a");
                        const stamp = new Date().toISOString().slice(0, 10);
                        a.href = url; a.download = `whatsapp-rewind-${stamp}.json`;
                        document.body.appendChild(a); a.click(); a.remove();
                        window.setTimeout(() => URL.revokeObjectURL(url), 4000);
                        const n = data && data.count != null ? data.count : 0;
                        panelToast(`Exported ${n} message${n === 1 ? "" : "s"} to your downloads`);
                    }).catch(() => panelToast("Export failed — keep WhatsApp open and try again", "err"))
                      .finally(() => { exp.disabled = false; });
                } else {
                    panelToast("Your encrypted vault is messages.db in %LOCALAPPDATA%\\WhatsAppRewind — copy that file to back it up");
                }
            });
            const imp = body.querySelector('[data-action="import"]');
            if (imp) {
                imp.addEventListener("click", () => panelToast("Import runs from the desktop app"));
                imp.addEventListener("dragover", (e) => { e.preventDefault(); imp.classList.add("drag"); });
                imp.addEventListener("dragleave", () => imp.classList.remove("drag"));
                imp.addEventListener("drop", (e) => { e.preventDefault(); imp.classList.remove("drag"); panelToast("Import runs from the desktop app"); });
            }
        }

        if (id === "delete") {
            const wipe = body.querySelector('[data-action="wipe"]');
            if (wipe) wipe.addEventListener("click", () => {
                panelConfirm({
                    title: "Delete all captured data?",
                    body: "This permanently clears every captured edit and deletion stored on this PC. WhatsApp itself is untouched.",
                    confirmLabel: "Delete everything",
                    requireText: "DELETE",
                    onConfirm: () => {
                        bridgeRequest("clear_all").then((res) => {
                            const n = res && res.removed != null ? res.removed : 0;
                            panelState.overview = { captured: 0, edited: 0, deleted: 0, recent: [] };
                            if (panelState.section === "delete") panelGo("delete");
                            panelToast(`Deleted ${n} captured message${n === 1 ? "" : "s"} from this PC`);
                            refreshOverview();
                        }).catch(() => panelToast("Couldn't clear the vault — keep WhatsApp open and try again", "err"));
                    },
                });
            });
        }
    }

    function buildPanel() {
        const container = appContainer();
        if (!container) return null;
        let panel = document.getElementById(PANEL_ID);
        if (panel) return panel;

        panel = document.createElement("div");
        panel.id = PANEL_ID;
        panel.setAttribute("role", "dialog");
        panel.setAttribute("aria-label", "WhatsApp Rewind settings");

        const menuHtml = PANEL_MENU.map((grp) =>
            `<div class="wlx-menu-group">${escapeHtml(grp.group)}</div>` +
            grp.items.map((it) =>
                `<button class="wlx-item${it.danger ? " danger" : ""}${it.id === panelState.section ? " active" : ""}" data-id="${it.id}">${svg(it.icon, 18)}<span>${escapeHtml(it.label)}</span>${svg("chevron-right", 16)}</button>`
            ).join("")
        ).join("");

        panel.innerHTML =
            `<div class="wlx-navscrim" data-role="navscrim"></div>` +
            `<aside class="wlx-side">` +
                `<div class="wlx-side-head">` +
                    `<div class="wlx-mark">${svg("rewind", 22)}</div>` +
                    `<div class="wlx-brand"><b>WhatsApp Rewind</b><small>Local message vault</small></div>` +
                    `<button class="wlx-toggle${panelState.enabled ? " on" : ""}" role="switch" aria-checked="${panelState.enabled}" aria-label="Toggle capture"><span class="wlx-toggle__knob"></span></button>` +
                `</div>` +
                `<div class="wlx-menu">${menuHtml}</div>` +
                `<div class="wlx-side-foot">${svg("shield", 22)}<div><b>Private &amp; secure</b><small>Stored locally, encrypted.</small></div></div>` +
            `</aside>` +
            `<div class="wlx-main">` +
                `<div class="wlx-main-head">` +
                    `<button class="wlx-burger" data-role="burger" aria-label="Menu">${svg("stack", 20)}</button>` +
                    `<div class="wlx-head-text"><h2>Home</h2><p>Your local message vault at a glance</p></div>` +
                    `<button class="wlx-close" data-role="close" aria-label="Close settings">${svg("close", 20)}</button>` +
                `</div>` +
                `<div class="wlx-body"></div>` +
            `</div>` +
            `<div class="wlx-scrim" data-role="scrim"></div>` +
            `<div class="wlx-toasts" aria-live="polite"></div>`;

        container.appendChild(panel);

        // wiring
        panel.querySelectorAll(".wlx-item").forEach((el) => el.addEventListener("click", () => panelGo(el.dataset.id)));
        panel.querySelector('[data-role="close"]').addEventListener("click", () => closePanel());
        panel.querySelector('[data-role="burger"]').addEventListener("click", () => panel.classList.toggle("nav-open"));
        panel.querySelector('[data-role="navscrim"]').addEventListener("click", () => panel.classList.remove("nav-open"));
        const toggle = panel.querySelector(".wlx-toggle");
        toggle.addEventListener("click", () => {
            panelState.enabled = !panelState.enabled;
            toggle.classList.toggle("on", panelState.enabled);
            toggle.setAttribute("aria-checked", String(panelState.enabled));
            panelToast(panelState.enabled ? "Capture resumed" : "Capture paused (this session)");
            if (panelState.section === "home" || panelState.section === "connections") panelGo(panelState.section);
        });

        // panel-width responsiveness
        if (typeof ResizeObserver === "function") {
            panelState.narrowObserver = new ResizeObserver(() => applyPanelMetrics(panel));
            panelState.narrowObserver.observe(panel);
        }

        return panel;
    }

    function refreshOverview() {
        if (panelState.loading) return;
        panelState.loading = true;
        queryOverview()
            .then((o) => {
                panelState.overview = o || { captured: 0, edited: 0, deleted: 0, recent: [] };
            })
            .catch(() => {
                panelState.overview = panelState.overview || { captured: 0, edited: 0, deleted: 0, recent: [] };
            })
            .finally(() => {
                panelState.loading = false;
                const panel = document.getElementById(PANEL_ID);
                if (panel && panel.classList.contains("open")) panelGo(panelState.section);
            });
    }

    function closePanel() {
        const panel = document.getElementById(PANEL_ID);
        if (!panel) return;
        panel.classList.remove("open");
        panel.classList.remove("nav-open");
        document.getElementById(SIDEBAR_ID)?.setAttribute("aria-pressed", "false");
    }

    function toggleLoggerPanel() {
        injectPanelStyles();
        const panel = buildPanel();
        if (!panel) return;
        const button = document.getElementById(SIDEBAR_ID);
        const willOpen = !panel.classList.contains("open");

        if (willOpen) {
            applyPanelMetrics(panel);
            panel.classList.add("open");
            button?.setAttribute("aria-pressed", "true");
            panelGo(panelState.section);
            refreshOverview();
        } else {
            closePanel();
        }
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
        button.setAttribute("aria-label", "WhatsApp Rewind");
        button.setAttribute("title", "WhatsApp Rewind");
        button.setAttribute("aria-pressed", "false");

        const buttonSvg = button.querySelector("svg") || document.createElementNS("http://www.w3.org/2000/svg", "svg");
        buttonSvg.setAttribute("viewBox", "0 0 24 24");
        buttonSvg.setAttribute("width", "24");
        buttonSvg.setAttribute("height", "24");
        buttonSvg.innerHTML = `<path fill="currentColor" d="${iconPath("rewind")}"/>`;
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
        };
        const onKey = (event) => {
            if (event.key !== "Escape") return;
            if (state.activeCard) {
                const badge = state.activeCard.badge;
                closeCard();
                badge?.focus();
                return;
            }
            const panel = document.getElementById(PANEL_ID);
            if (panel?.classList.contains("open")) {
                if (panel.querySelector(".wlx-scrim.open")) {
                    panel.querySelector(".wlx-scrim").classList.remove("open");
                    panel.querySelector(".wlx-scrim").innerHTML = "";
                } else if (panel.classList.contains("nav-open")) {
                    panel.classList.remove("nav-open");
                } else {
                    closePanel();
                }
                return;
            }
            document.getElementById(DRAWER_ID)?.classList.remove("open");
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
        document.getElementById(PANEL_STYLE_ID)?.remove();
        document.getElementById(DRAWER_ID)?.remove();
        panelState.narrowObserver?.disconnect();
        panelState.narrowObserver = null;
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
        injectPanelStyles();
        injectSidebarButton();
        decorateMessageBubbles();
        startObserver();
        registerWppListeners();

        const interval = window.setInterval(() => {
            injectStyles();
            injectPanelStyles();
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
        panelState.narrowObserver?.disconnect();
        panelState.narrowObserver = null;
        document.getElementById(PANEL_STYLE_ID)?.remove();
        document.getElementById(PANEL_ID)?.remove();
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
