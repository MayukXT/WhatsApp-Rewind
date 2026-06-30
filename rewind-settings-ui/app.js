/* ============================================================
   WhatsApp Rewind — Settings UI
   Data-driven rail + menu, a small client-side router with real
   working sections, toasts, modal, search, and responsive nav.
   No dependencies; all icons are inline SVG.
   ============================================================ */
(function () {
  "use strict";

  /* ---------- icon set (24x24) ---------- */
  const ICONS = {
    walogo:
      '<svg viewBox="0 0 32 32"><path fill="#25d366" d="M16 0a16 16 0 0 0-13.8 24l-2.2 8 8.2-2.2A16 16 0 1 0 16 0z"/><path fill="#161717" d="M12.5 8.8c-.3-.7-.6-.7-.9-.7h-.8c-.3 0-.7.1-1 .5s-1.3 1.3-1.3 3.1 1.3 3.6 1.5 3.9 2.6 4.1 6.3 5.6c3.1 1.2 3.7 1 4.4.9.7-.1 2.2-.9 2.5-1.8.3-.9.3-1.6.2-1.8-.1-.2-.4-.3-.8-.5s-2.2-1.1-2.6-1.2c-.3-.1-.6-.2-.8.2s-.9 1.2-1.1 1.4c-.2.2-.4.3-.8.1s-1.5-.6-2.9-1.8c-1.1-1-1.8-2.2-2-2.6-.2-.4 0-.6.2-.8.2-.2.4-.4.5-.7.2-.2.2-.4.4-.7z"/></svg>',
    "win-min": '<svg viewBox="0 0 24 24"><line x1="6" y1="12" x2="18" y2="12" stroke="currentColor" stroke-width="1.4"/></svg>',
    "win-max": '<svg viewBox="0 0 24 24"><rect x="6.5" y="6.5" width="11" height="11" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
    "win-close": '<svg viewBox="0 0 24 24"><line x1="7" y1="7" x2="17" y2="17" stroke="currentColor" stroke-width="1.5"/><line x1="17" y1="7" x2="7" y2="17" stroke="currentColor" stroke-width="1.5"/></svg>',

    /* rail */
    chat: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 3C6.9 3 2.8 6.5 2.8 11c0 2.4 1.2 4.6 3.1 6-.1 1-.6 2.4-1.5 3.4 1.7-.2 3.4-.9 4.6-1.7 1 .3 2 .4 3 .4 5.1 0 9.2-3.5 9.2-8s-4.1-7.6-9.2-7.6z"/></svg>',
    phone: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6.6 10.8c1.4 2.8 3.8 5.1 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1C10.6 21 3 13.4 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.2.2 2.4.6 3.6.1.4 0 .7-.2 1l-2.3 2.2z"/></svg>',
    status: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="3.2"/><path d="M12 4.5a7.5 7.5 0 0 1 0 15M12 4.5a7.5 7.5 0 0 0 0 15" stroke-dasharray="2.5 3"/></svg>',
    channels: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 8h11a3 3 0 0 1 3 3 3 3 0 0 1-3 3H8l-4 3V8z"/><path d="M20 8v8" stroke-linecap="round"/></svg>',
    communities: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm7 0a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM3 18.5C3 15.9 6 14.5 9 14.5s6 1.4 6 4v.5H3v-.5zm13.5-3.9c1.9.3 4.5 1.3 4.5 3.4v1h-4v-.5c0-1.5-.7-2.8-1.8-3.6.4-.2.8-.3 1.3-.3z"/></svg>',
    archive: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3.5" y="4.5" width="17" height="4" rx="1"/><path d="M5 8.5V18a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 18V8.5"/><path d="M9.5 12.5h5" stroke-linecap="round"/></svg>',
    settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="3"/><path d="M19.4 13a7.5 7.5 0 0 0 0-2l2-1.5-2-3.5-2.4 1a7.5 7.5 0 0 0-1.7-1l-.4-2.5h-4l-.4 2.5a7.5 7.5 0 0 0-1.7 1l-2.4-1-2 3.5L4.6 11a7.5 7.5 0 0 0 0 2l-2 1.5 2 3.5 2.4-1a7.5 7.5 0 0 0 1.7 1l.4 2.5h4l.4-2.5a7.5 7.5 0 0 0 1.7-1l2.4 1 2-3.5-2-1.5z"/></svg>',
    avatar: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm0 2c-3.3 0-8 1.7-8 5v1h16v-1c0-3.3-4.7-5-8-5z"/></svg>',

    /* sidebar chrome */
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3" stroke-linecap="round"/></svg>',
    shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 3l7 3v5c0 4.4-3 8.3-7 9.5C8 19.3 5 15.4 5 11V6l7-3z"/><path d="M9 12l2 2 4-4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="5.5" y="10.5" width="13" height="9" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></svg>',
    unlock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="5.5" y="10.5" width="13" height="9" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 6.9-1" stroke-linecap="round"/></svg>',

    /* menu rows + sections */
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M4 11.5L12 4l8 7.5"/><path d="M6 10.5V19a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-8.5"/><path d="M10 20v-5h4v5"/></svg>',
    connections: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M9 15l6-6"/><path d="M7.5 10.5 6 12a3.5 3.5 0 0 0 5 5l1.5-1.5"/><path d="M16.5 13.5 18 12a3.5 3.5 0 0 0-5-5l-1.5 1.5"/></svg>',
    captured: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.5 8.5 0 1 1-3.3-6.7"/><path d="M21 4v4h-4"/><path d="M12 8v4l3 2"/></svg>',
    passkey: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="8" cy="9" r="4"/><path d="M11 11.5l7 7M15 15l2 2M14 14l1.5 1.5" stroke-linecap="round"/></svg>',
    importexport: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 21V5M7 5L3.5 8.5M7 5l3.5 3.5"/><path d="M17 3v16M17 19l3.5-3.5M17 19l-3.5-3.5"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6.5h16M9 6.5V4.5h6v2M6.5 6.5L7.5 20a1 1 0 0 0 1 .9h7a1 1 0 0 0 1-.9l1-13.5"/><path d="M10 10.5v6M14 10.5v6"/></svg>',
    about: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5" stroke-linecap="round"/><circle cx="12" cy="7.8" r="1.1" fill="currentColor" stroke="none"/></svg>',
    chevron: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>',
    menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',

    /* welcome */
    rewind: '<svg viewBox="0 0 24 24" fill="none"><path d="M12 3C6.8 3 2.5 6.6 2.5 11c0 1.95.85 3.7 2.2 5.05L3 21l4.7-1.3A11 11 0 0 0 12 19c5.2 0 9.5-3.6 9.5-8S17.2 3 12 3Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M11.6 9 8.3 11.3l3.3 2.3V9Z" fill="currentColor"/><path d="M15.4 9l-3.3 2.3 3.3 2.3V9Z" fill="currentColor"/></svg>',
    capture: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16"/><circle cx="12" cy="12" r="3"/></svg>',
    secure: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3l7 3v5c0 4.4-3 8.3-7 9.5C8 19.3 5 15.4 5 11V6l7-3z"/><path d="M9 12l2 2 4-4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    powerful: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2 4 13h7l-1 9 9-11h-7l1-9Z"/></svg>',
    bulb: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M9 18h6M10 21h4" stroke-linecap="round"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z"/></svg>',

    /* misc */
    bolt: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M13 2 4 13h7l-1 9 9-11h-7l1-9Z"/></svg>',
    edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L18.5 9.5a2 2 0 0 0 0-2.8l-1.2-1.2a2 2 0 0 0-2.8 0L4 16v4Z"/><path d="M13.5 6.5l4 4"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    db: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6"/></svg>',
    activity: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h4l2.5 7 5-14L17 12h4"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-.7 4.5"/><path d="M20 5v6h-6"/></svg>',
    download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M8 11l4 4 4-4"/><path d="M5 19h14"/></svg>',
    upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4M8 8l4-4 4 4"/><path d="M5 19h14"/></svg>',
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7"/></svg>',
    eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/></svg>',
    "eye-off": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M3 3l18 18"/><path d="M10.6 6.2A9.7 9.7 0 0 1 12 6c6 0 9.5 6 9.5 6a16 16 0 0 1-3 3.6M6.3 7.6A16 16 0 0 0 2.5 12S6 18 12 18a9.3 9.3 0 0 0 3.3-.6"/><path d="M9.8 9.9A3 3 0 0 0 14 14.2"/></svg>',
    link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M9 15l6-6"/><path d="M7.5 10.5 6 12a3.5 3.5 0 0 0 5 5l1.5-1.5M16.5 13.5 18 12a3.5 3.5 0 0 0-5-5l-1.5 1.5"/></svg>',
    storage: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3.5" y="4.5" width="17" height="6" rx="1.5"/><rect x="3.5" y="13.5" width="17" height="6" rx="1.5"/><path d="M7 7.5h.01M7 16.5h.01" stroke-linecap="round"/></svg>',
    "external": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14 5h5v5M19 5l-8 8"/><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/></svg>',
    github: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.34-3.37-1.34-.45-1.16-1.1-1.47-1.1-1.47-.9-.62.07-.6.07-.6 1 .07 1.53 1.03 1.53 1.03.9 1.52 2.34 1.08 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.55-1.11-4.55-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.02a9.5 9.5 0 0 1 5 0c1.91-1.29 2.75-1.02 2.75-1.02.55 1.38.2 2.4.1 2.65.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.69-4.57 4.94.36.31.68.92.68 1.85v2.74c0 .27.18.58.69.48A10 10 0 0 0 12 2Z"/></svg>',
    spark: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l1.6 5.2L19 9l-5.4 1.8L12 16l-1.6-5.2L5 9l5.4-1.8L12 2Z"/></svg>',
    "alert": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 2.5 20h19L12 3Z"/><path d="M12 10v4M12 17h.01"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 11v5" stroke-linecap="round"/><circle cx="12" cy="7.6" r="1" fill="currentColor" stroke="none"/></svg>',
    play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7L8 5Z"/></svg>',
  };
  const svg = (name) => ICONS[name] || "";

  /* ---------- small DOM helpers ---------- */
  const $ = (sel, root = document) => root.querySelector(sel);
  const el = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; };
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* hydrate static [data-icon] placeholders */
  document.querySelectorAll("[data-icon]").forEach((n) => { n.innerHTML = svg(n.getAttribute("data-icon")); });

  /* =========================================================
     Mock data (stands in for the Rust bridge / SQLite)
     ========================================================= */
  const AVATAR_COLORS = ["#0a7cff", "#ff7a45", "#26b5a3", "#b06be3", "#e0556e", "#3aa76d", "#d6a435", "#5b8def"];
  const initials = (name) => name.split(/\s+/).slice(0, 2).map((w) => w[0] || "").join("").toUpperCase();
  const colorFor = (name) => AVATAR_COLORS[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_COLORS.length];

  const STORE = {
    enabled: true,
    vaultLocked: false,
    account: { name: "Alex Rivera", phone: "+1 415 ••• 0137" },
    bridge: { attached: true, port: 52119, db: "%LOCALAPPDATA%\\WhatsAppRewind\\rewind.db", cipher: "SQLCipher · AES-256", lastEvent: "just now" },
    autostart: true,
    stats: { captured: 1248, edits: 37, deletes: 12, storage: "4.2 MB" },
    messages: [
      { id: "m1", name: "Priya Shah", type: "delete", time: "2:14 pm", versions: [
        { role: "del", label: "Deleted message", time: "deleted 2:15 pm", text: "Recovered: \"Can you send me the invoice before the call?\"" },
      ] },
      { id: "m2", name: "Dev Team", type: "edit", n: 2, time: "1:02 pm", versions: [
        { role: "now", label: "Now showing", time: "1:05 pm", text: "Deploy is live — ping me if anything looks off." },
        { role: "prior", label: "Before last edit", time: "1:03 pm", text: "Deploy is live, ping me if anything looks weird." },
        { role: "prior", label: "Original", time: "1:02 pm", text: "deploy is going out now" },
      ] },
      { id: "m3", name: "Mom", type: "edit", n: 1, time: "11:48 am", versions: [
        { role: "now", label: "Now showing", time: "11:49 am", text: "Dinner at 8, don't be late ❤️" },
        { role: "prior", label: "Original", time: "11:48 am", text: "Dinner at 7, don't be late" },
      ] },
      { id: "m4", name: "Sam Okafor", type: "delete", time: "Yesterday", versions: [
        { role: "del", label: "Deleted message", time: "deleted 9:30 pm", text: "Recovered: \"forget what I said earlier 😅\"" },
      ] },
      { id: "m5", name: "Landlord", type: "edit", n: 1, time: "Yesterday", versions: [
        { role: "now", label: "Now showing", time: "4:21 pm", text: "Rent is due on the 5th this month." },
        { role: "prior", label: "Original", time: "4:20 pm", text: "Rent is due on the 1st this month." },
      ] },
      { id: "m6", name: "Booking", type: "delete", time: "Mon", versions: [
        { role: "del", label: "Deleted message", time: "deleted Mon", text: "Recovered: \"Your reservation code is 7F2QК9.\"" },
      ] },
      { id: "m7", name: "Jordan Lee", type: "edit", n: 3, time: "Sun", versions: [
        { role: "now", label: "Now showing", time: "Sun", text: "Let's meet at the new cafe on 5th." },
        { role: "prior", label: "Before last edit", time: "Sun", text: "Let's meet at the cafe on 5th." },
        { role: "prior", label: "Earlier edit", time: "Sun", text: "Let's meet at the cafe." },
        { role: "prior", label: "Original", time: "Sun", text: "wanna grab coffee?" },
      ] },
      { id: "m8", name: "Work Group", type: "delete", time: "Sun", versions: [
        { role: "del", label: "Deleted message", time: "deleted Sun", text: "Recovered: \"the figures in the deck are wrong, hold on\"" },
      ] },
    ],
  };

  /* =========================================================
     Toasts
     ========================================================= */
  const toastsEl = $("#toasts");
  function toast(message, type = "ok") {
    const icon = type === "danger" ? "alert" : type === "info" ? "info" : "check";
    const t = el("div", `toast toast--${type}`, `<span class="toast__icon">${svg(icon)}</span><span>${esc(message)}</span>`);
    toastsEl.appendChild(t);
    const kill = () => { t.classList.add("out"); setTimeout(() => t.remove(), 220); };
    const timer = setTimeout(kill, 2600);
    t.addEventListener("click", () => { clearTimeout(timer); kill(); });
  }

  /* =========================================================
     Modal (with focus trap)
     ========================================================= */
  const scrim = $("#scrim");
  let lastFocus = null;
  function openModal({ icon = "alert", danger = true, title, body, confirmLabel = "Confirm", cancelLabel = "Cancel", requireText, onConfirm }) {
    lastFocus = document.activeElement;
    scrim.innerHTML = "";
    const modal = el("div", "modal");
    modal.innerHTML =
      `<div class="modal__icon" style="${danger ? "" : "background:var(--green-tint);color:var(--green)"}">${svg(icon)}</div>` +
      `<div class="modal__title">${esc(title)}</div>` +
      `<div class="modal__body">${body}</div>` +
      (requireText ? `<div class="modal__confirm"><input class="input" id="modalConfirmInput" placeholder="Type ${esc(requireText)} to confirm" autocomplete="off" /></div>` : "") +
      `<div class="modal__actions">` +
        `<button class="btn btn--ghost" data-act="cancel">${esc(cancelLabel)}</button>` +
        `<button class="btn ${danger ? "btn--danger" : "btn--primary"}" data-act="ok" ${requireText ? "disabled" : ""}>${esc(confirmLabel)}</button>` +
      `</div>`;
    scrim.appendChild(modal);
    scrim.classList.add("show");
    scrim.setAttribute("aria-hidden", "false");

    const okBtn = $('[data-act="ok"]', modal);
    if (requireText) {
      const inp = $("#modalConfirmInput", modal);
      inp.addEventListener("input", () => { okBtn.disabled = inp.value.trim().toUpperCase() !== requireText.toUpperCase(); });
      setTimeout(() => inp.focus(), 60);
    } else {
      setTimeout(() => okBtn.focus(), 60);
    }
    $('[data-act="cancel"]', modal).addEventListener("click", closeModal);
    okBtn.addEventListener("click", () => { closeModal(); onConfirm && onConfirm(); });

    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); closeModal(); }
      if (e.key === "Tab") {
        const f = modal.querySelectorAll("button:not([disabled]), input, [tabindex]");
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    scrim._onKey = onKey;
    document.addEventListener("keydown", onKey, true);
    scrim.onclick = (e) => { if (e.target === scrim) closeModal(); };
  }
  function closeModal() {
    if (!scrim.classList.contains("show")) return;
    scrim.classList.remove("show");
    scrim.setAttribute("aria-hidden", "true");
    document.removeEventListener("keydown", scrim._onKey, true);
    setTimeout(() => { scrim.innerHTML = ""; }, 200);
    lastFocus && lastFocus.focus && lastFocus.focus();
  }

  /* =========================================================
     Copy helper
     ========================================================= */
  function copyText(text, btn) {
    const done = () => { btn.classList.add("copied"); btn.innerHTML = svg("check"); setTimeout(() => { btn.classList.remove("copied"); btn.innerHTML = svg("copy"); }, 1400); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done).catch(done);
    else { const ta = el("textarea"); ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0"; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); } catch (_) {} ta.remove(); done(); }
    toast("Copied to clipboard", "info");
  }

  /* =========================================================
     Left rail — Rewind extension icon sits ABOVE the settings gear
     ========================================================= */
  const RAIL_TOP = [
    { icon: "chat", tip: "Chats", active: true, badge: "2" },
    { icon: "phone", tip: "Calls", badge: "1", badgeRed: true },
    { icon: "status", tip: "Status", dot: true },
    { icon: "channels", tip: "Channels", dot: true },
    { icon: "communities", tip: "Communities" },
  ];
  function railButton(item) {
    const b = el("button", "rail-item fr" + (item.active ? " is-active" : ""));
    b.type = "button";
    b.setAttribute("data-tip", item.tip);
    b.setAttribute("aria-label", item.tip);
    b.innerHTML = svg(item.icon);
    if (item.badge) { const x = el("span", "rail-badge" + (item.badgeRed ? " rail-badge--red" : "")); x.textContent = item.badge; b.appendChild(x); }
    if (item.dot) b.appendChild(el("span", "rail-dot"));
    return b;
  }
  function buildRail() {
    const rail = $("#rail");
    rail.innerHTML = "";
    RAIL_TOP.forEach((i) => rail.appendChild(railButton(i)));
    rail.appendChild(el("div", "rail__sep"));
    rail.appendChild(railButton({ icon: "archive", tip: "Archived" }));
    rail.appendChild(el("div", "rail__spacer"));

    // Rewind extension button — placed right above Settings.
    const ext = el("button", "rail-ext fr is-active");
    ext.type = "button";
    ext.id = "railExt";
    ext.setAttribute("data-tip", "WhatsApp Rewind");
    ext.setAttribute("aria-label", "WhatsApp Rewind");
    ext.setAttribute("aria-pressed", "true");
    ext.innerHTML = svg("rewind");
    ext.addEventListener("click", () => { go(currentId || "welcome"); openNav(); toast("WhatsApp Rewind is open", "info"); });
    rail.appendChild(ext);

    rail.appendChild(railButton({ icon: "settings", tip: "Settings" }));

    const avatar = el("button", "rail-avatar fr");
    avatar.type = "button";
    avatar.setAttribute("data-tip", "Profile");
    avatar.setAttribute("aria-label", "Profile");
    avatar.innerHTML = svg("avatar") + '<span class="rail-avatar__dot"></span>';
    rail.appendChild(avatar);
  }

  /* =========================================================
     Sidebar menu (grouped, data-driven) + router
     ========================================================= */
  const MENU = [
    { group: "Overview", items: [
      { id: "home", icon: "home", title: "Home", sub: "Overview & quick actions" },
    ] },
    { group: "Data & access", items: [
      { id: "connections", icon: "connections", title: "Connections", sub: "WhatsApp & bridge status" },
      { id: "captured", icon: "captured", title: "All Captured Msgs", sub: "Edited & deleted history", pill: () => String(STORE.messages.length) },
      { id: "passkey", icon: "passkey", title: "Passkey", sub: "Local encryption key" },
      { id: "importexport", icon: "importexport", title: "Import / Export", sub: "Back up or restore" },
    ] },
    { group: "General", items: [
      { id: "about", icon: "about", title: "About", sub: "Version & safety model" },
      { id: "delete", icon: "trash", title: "Delete Extension", sub: "Remove WhatsApp Rewind", danger: true },
    ] },
  ];
  const ALL_ITEMS = MENU.flatMap((g) => g.items);
  const menuEl = $("#menu");

  function renderMenu(filter = "") {
    const q = filter.trim().toLowerCase();
    menuEl.innerHTML = "";
    let shown = 0;
    MENU.forEach((grp) => {
      const items = grp.items.filter((m) => !q || m.title.toLowerCase().includes(q) || m.sub.toLowerCase().includes(q));
      if (!items.length) return;
      menuEl.appendChild(el("div", "menu-group__label", esc(grp.group)));
      items.forEach((m) => {
        shown++;
        const row = el("button", "menu-item fr" + (m.danger ? " is-danger" : "") + (m.id === currentId ? " is-active" : ""));
        row.type = "button";
        row.dataset.id = m.id;
        if (m.id === currentId) row.setAttribute("aria-current", "page");
        const pill = m.pill ? `<span class="menu-item__pill">${esc(m.pill())}</span>` : "";
        row.innerHTML =
          `<span class="menu-item__icon">${svg(m.icon)}</span>` +
          `<span class="menu-item__body"><span class="menu-item__title">${esc(m.title)}</span><span class="menu-item__sub">${esc(m.sub)}</span></span>` +
          pill + `<span class="menu-item__chev">${svg("chevron")}</span>`;
        row.addEventListener("click", () => go(m.id));
        menuEl.appendChild(row);
      });
    });
    if (!shown) menuEl.appendChild(el("div", "menu-empty", "No settings match your search."));
  }

  /* ---- router ---- */
  let currentId = null;
  const content = $("#content");

  const ROUTABLE = new Set(["welcome", "home", "connections", "captured", "passkey", "importexport", "about"]);
  function go(id) {
    if (id === "delete") { confirmDelete(); return; }
    currentId = id;
    if (ROUTABLE.has(id)) { const h = "#" + id; if (location.hash !== h) { suppressHash = true; location.hash = h; } }
    renderMenu($("#searchInput").value || "");
    const section = SECTIONS[id] || SECTIONS.welcome;
    content.scrollTop = 0;
    content.innerHTML = "";
    const view = el("div", "view");
    if (id === "welcome" || !SECTIONS[id]) {
      view.appendChild(welcomeView());
    } else {
      view.appendChild(sectionHeader(section));
      const bodyWrap = el("div", "section-body");
      section.render(bodyWrap);
      view.appendChild(bodyWrap);
    }
    content.appendChild(view);
    closeNav();
  }

  function sectionHeader(section) {
    const head = el("div", "section-head");
    const menuBtn = el("button", "section-head__menu fr", svg("menu"));
    menuBtn.type = "button"; menuBtn.setAttribute("aria-label", "Open menu");
    menuBtn.addEventListener("click", openNav);
    head.appendChild(menuBtn);
    head.appendChild(el("div", "section-head__icon" + (section.danger ? " danger" : ""), svg(section.icon)));
    const text = el("div", "section-head__text",
      `<div class="section-head__title">${esc(section.title)}</div><div class="section-head__sub">${esc(section.sub)}</div>`);
    head.appendChild(text);
    if (section.actions) { const a = el("div", "section-head__actions"); section.actions(a); head.appendChild(a); }
    return head;
  }

  /* =========================================================
     Views
     ========================================================= */
  function welcomeView() {
    const w = el("div", "welcome");
    w.innerHTML =
      `<div class="welcome__logo"><span class="ring ring--outer"></span><span class="ring ring--mid"></span><span class="welcome__core">${svg("rewind")}</span></div>` +
      `<h1 class="welcome__title">Welcome to WhatsApp Rewind</h1>` +
      `<p class="welcome__sub">Quietly capture, view, and recover your WhatsApp messages — even the ones that get edited or disappear.</p>` +
      `<div class="features">` +
        `<div class="feature"><span class="feature__icon">${svg("capture")}</span><span class="feature__text"><span class="feature__title">Capture</span><span class="feature__sub">Auto-saves edits & deletes</span></span></div>` +
        `<div class="feature"><span class="feature__icon">${svg("secure")}</span><span class="feature__text"><span class="feature__title">Secure</span><span class="feature__sub">Encrypted, local-only</span></span></div>` +
        `<div class="feature"><span class="feature__icon">${svg("powerful")}</span><span class="feature__text"><span class="feature__title">Powerful</span><span class="feature__sub">Search & export history</span></span></div>` +
      `</div>` +
      `<div class="linkrow" style="justify-content:center">` +
        `<button class="btn btn--primary" data-go="home">${svg("home")}<span>Open dashboard</span></button>` +
        `<button class="btn btn--ghost" data-go="captured">${svg("captured")}<span>View captured</span></button>` +
      `</div>`;
    w.querySelectorAll("[data-go]").forEach((b) => b.addEventListener("click", () => go(b.dataset.go)));
    return w;
  }

  const SECTIONS = {
    welcome: { render() {} },

    /* ---------------- HOME ---------------- */
    home: {
      icon: "home", title: "Home", sub: "Your capture overview at a glance",
      render(root) {
        const paused = !STORE.enabled;
        const banner = el("div", "banner" + (paused ? " off" : ""));
        banner.innerHTML =
          `<span class="banner__pulse"></span>` +
          `<div class="banner__text"><div class="banner__title">${paused ? "Capture paused" : "Capture active"}</div>` +
          `<div class="banner__sub">${paused ? "Toggle the extension on to resume saving history." : `Connected as <b>${esc(STORE.account.phone)}</b> · last event ${esc(STORE.bridge.lastEvent)}`}</div></div>`;
        const btn = el("button", "btn btn--sm " + (paused ? "btn--primary" : "btn--ghost"), paused ? "Resume" : "Pause");
        btn.addEventListener("click", () => setEnabled(!STORE.enabled));
        banner.appendChild(btn);
        root.appendChild(banner);

        const stats = [
          { icon: "captured", cls: "", num: STORE.stats.captured.toLocaleString(), label: "Messages captured", trend: "+128 this week" },
          { icon: "edit", cls: "teal", num: STORE.stats.edits, label: "Edits recovered", trend: "+5 this week" },
          { icon: "trash", cls: "red", num: STORE.stats.deletes, label: "Deletes recovered", trend: "+2 this week" },
          { icon: "storage", cls: "amber", num: STORE.stats.storage, label: "Local storage", trend: "flat:of 50 MB" },
        ];
        const grid = el("div", "grid grid--stats");
        stats.forEach((s) => {
          const flat = s.trend.startsWith("flat:");
          grid.appendChild(el("div", "card stat",
            `<div class="stat__top"><span class="stat__icon ${s.cls}">${svg(s.icon)}</span></div>` +
            `<div class="stat__num">${esc(s.num)}</div>` +
            `<div class="stat__label">${esc(s.label)}</div>` +
            `<div class="stat__trend ${flat ? "flat" : ""}">${flat ? "" : svg("activity")}${esc(flat ? s.trend.slice(5) : s.trend)}</div>`));
        });
        root.appendChild(grid);

        // recent activity
        const block = el("div", "block");
        block.innerHTML = `<div class="block__head"><span class="block__title">Recent activity</span></div>`;
        const head = $(".block__head", block);
        const link = el("button", "block__link", "View all");
        link.addEventListener("click", () => go("captured"));
        head.appendChild(link);
        const rows = el("div", "rows");
        STORE.messages.slice(0, 4).forEach((m) => {
          const del = m.type === "delete";
          const r = el("div", "row");
          r.innerHTML =
            `<span class="msg__avatar" style="width:34px;height:34px;flex:0 0 34px;font-size:13px;background:${colorFor(m.name)}">${esc(initials(m.name))}</span>` +
            `<div class="row__body"><div class="row__title">${esc(m.name)}</div><div class="row__sub">${esc(del ? "Deleted a message" : `Edited a message${m.n > 1 ? ` (${m.n}×)` : ""}`)}</div></div>` +
            `<span class="tag ${del ? "tag--delete" : "tag--edit"}">${svg(del ? "trash" : "edit")}${del ? "Deleted" : "Edited"}</span>` +
            `<span class="msg__time" style="margin-left:10px">${esc(m.time)}</span>`;
          r.style.cursor = "pointer";
          r.addEventListener("click", () => go("captured"));
          rows.appendChild(r);
        });
        block.appendChild(rows);
        root.appendChild(block);

        // quick actions
        const qa = el("div", "block");
        qa.innerHTML = `<div class="block__head"><span class="block__title">Quick actions</span></div>`;
        const actions = el("div", "grid grid--2");
        [
          { icon: "captured", t: "Browse captured", s: "Search every saved version", go: "captured" },
          { icon: "download", t: "Export backup", s: "Save an encrypted archive", go: "importexport" },
          { icon: "passkey", t: STORE.vaultLocked ? "Unlock vault" : "Lock vault", s: "Protect with your passkey", act: "vault" },
          { icon: "connections", t: "Connection status", s: "Check the bridge", go: "connections" },
        ].forEach((a) => {
          const c = el("button", "card row fr");
          c.type = "button"; c.style.cursor = "pointer"; c.style.width = "100%"; c.style.textAlign = "left";
          c.innerHTML = `<span class="row__icon" style="color:var(--green);background:var(--green-tint)">${svg(a.icon)}</span>` +
            `<div class="row__body"><div class="row__title">${esc(a.t)}</div><div class="row__sub">${esc(a.s)}</div></div>` +
            `<span class="menu-item__chev">${svg("chevron")}</span>`;
          c.addEventListener("click", () => { if (a.go) go(a.go); else if (a.act === "vault") { STORE.vaultLocked = !STORE.vaultLocked; toast(STORE.vaultLocked ? "Vault locked" : "Vault unlocked", "info"); go("home"); } });
          actions.appendChild(c);
        });
        qa.appendChild(actions);
        root.appendChild(qa);
      },
    },

    /* ---------------- CONNECTIONS ---------------- */
    connections: {
      icon: "connections", title: "Connections", sub: "WhatsApp account and the local capture bridge",
      actions(a) {
        const b = el("button", "btn btn--ghost btn--sm", svg("refresh") + "<span>Reconnect</span>");
        b.addEventListener("click", () => {
          b.disabled = true; b.innerHTML = svg("refresh") + "<span>Reconnecting…</span>";
          toast("Reconnecting to WhatsApp…", "info");
          setTimeout(() => { STORE.bridge.lastEvent = "just now"; toast("Bridge reconnected", "ok"); go("connections"); }, 1200);
        });
        a.appendChild(b);
      },
      render(root) {
        const ok = STORE.bridge.attached;
        const banner = el("div", "banner" + (ok ? "" : " off"));
        banner.innerHTML = `<span class="banner__pulse"></span><div class="banner__text">` +
          `<div class="banner__title">${ok ? "WhatsApp Desktop connected" : "Not connected"}</div>` +
          `<div class="banner__sub">Signed in as <b>${esc(STORE.account.name)}</b> · ${esc(STORE.account.phone)}</div></div>` +
          `<span class="tag tag--ok">${svg("check")}Live</span>`;
        root.appendChild(banner);

        const block = el("div", "block");
        block.innerHTML = `<div class="block__head"><span class="block__title">Capture bridge</span></div>`;
        const rows = el("div", "rows");
        const data = [
          { icon: "link", t: "Bridge status", s: "Attached via Chrome DevTools Protocol", tag: '<span class="tag tag--ok">Attached</span>' },
          { icon: "bolt", t: "Debug port", s: "Discovered automatically from WebView2", tag: `<span class="tag tag--muted">${STORE.bridge.port}</span>` },
          { icon: "db", t: "Database", s: STORE.bridge.db },
          { icon: "lock", t: "Encryption", s: STORE.bridge.cipher, tag: '<span class="tag tag--ok">On</span>' },
        ];
        data.forEach((d) => rows.appendChild(el("div", "row",
          `<span class="row__icon">${svg(d.icon)}</span><div class="row__body"><div class="row__title">${esc(d.t)}</div><div class="row__sub">${esc(d.s)}</div></div>` + (d.tag ? `<span class="row__action">${d.tag}</span>` : ""))));
        block.appendChild(rows);
        root.appendChild(block);

        // autostart toggle row
        const opt = el("div", "block");
        opt.innerHTML = `<div class="block__head"><span class="block__title">Startup</span></div>`;
        const row = el("div", "row");
        row.innerHTML = `<span class="row__icon">${svg("play")}</span><div class="row__body"><div class="row__title">Start with WhatsApp</div><div class="row__sub">Launch the capture bridge before WhatsApp opens</div></div>`;
        const tg = el("button", "toggle toggle--sm" + (STORE.autostart ? " is-on" : ""), '<span class="toggle__knob"></span>');
        tg.setAttribute("role", "switch"); tg.setAttribute("aria-checked", String(STORE.autostart));
        tg.addEventListener("click", () => { STORE.autostart = !STORE.autostart; tg.classList.toggle("is-on", STORE.autostart); tg.setAttribute("aria-checked", String(STORE.autostart)); toast(STORE.autostart ? "Auto-start enabled" : "Auto-start disabled", "info"); });
        row.appendChild(tg);
        const wrap = el("div", "rows"); wrap.appendChild(row); opt.appendChild(wrap);
        root.appendChild(opt);

        root.appendChild(el("div", "notice notice--info", `${svg("shield")}<div>The bridge never modifies WhatsApp files, injects DLLs, or touches WhatsApp's own databases. It only reads message events and stores them locally.</div>`));
      },
    },

    /* ---------------- ALL CAPTURED MSGS ---------------- */
    captured: {
      icon: "captured", title: "All Captured Msgs", sub: "Every edited and deleted message Rewind has saved",
      render(root) {
        let q = "", filter = "all";
        const counts = { all: STORE.messages.length, edit: STORE.messages.filter((m) => m.type === "edit").length, delete: STORE.messages.filter((m) => m.type === "delete").length };

        const toolbar = el("div", "toolbar");
        toolbar.innerHTML =
          `<div class="toolbar__search"><span class="toolbar__search-icon">${svg("search")}</span><input type="text" id="capSearch" placeholder="Search messages & chats" aria-label="Search captured messages"></div>` +
          `<div class="chips" role="tablist">` +
            `<button class="chip is-on" data-f="all" role="tab">All <span class="chip__count">${counts.all}</span></button>` +
            `<button class="chip" data-f="edit" role="tab">Edited <span class="chip__count">${counts.edit}</span></button>` +
            `<button class="chip" data-f="delete" role="tab">Deleted <span class="chip__count">${counts.delete}</span></button>` +
          `</div>`;
        root.appendChild(toolbar);
        const list = el("div", "msglist");
        root.appendChild(list);

        function draw() {
          list.innerHTML = "";
          const items = STORE.messages.filter((m) => {
            if (filter !== "all" && m.type !== filter) return false;
            if (!q) return true;
            const hay = (m.name + " " + m.versions.map((v) => v.text).join(" ")).toLowerCase();
            return hay.includes(q);
          });
          if (!items.length) {
            list.appendChild(el("div", "empty", `<div class="empty__icon">${svg("captured")}</div><div class="empty__title">No messages found</div><div class="empty__sub">Try a different search term or filter.</div>`));
            return;
          }
          items.forEach((m) => list.appendChild(msgCard(m)));
        }
        function msgCard(m) {
          const del = m.type === "delete";
          const card = el("div", "msg");
          const cur = m.versions.find((v) => v.role !== "prior") || m.versions[0];
          const snippet = (m.versions.find((v) => v.role === "now") || m.versions[0]).text;
          const tag = del ? `<span class="tag tag--delete">${svg("trash")}Deleted</span>` : `<span class="tag tag--edit">${svg("edit")}Edited${m.n > 1 ? ` ${m.n}×` : ""}</span>`;
          const head = el("button", "msg__head fr");
          head.type = "button"; head.setAttribute("aria-expanded", "false");
          head.innerHTML =
            `<span class="msg__avatar" style="background:${colorFor(m.name)}">${esc(initials(m.name))}</span>` +
            `<div class="msg__main"><div class="msg__row1"><span class="msg__name">${esc(m.name)}</span>${tag}<span class="msg__time">${esc(m.time)}</span></div>` +
            `<div class="msg__snippet">${esc(snippet)}</div></div>` +
            `<span class="msg__chev">${svg("chevron")}</span>`;
          const detail = el("div", "msg__detail");
          const inner = el("div", "msg__detail-inner");
          const vers = el("div", "msg__versions");
          m.versions.forEach((v) => {
            const ve = el("div", "ver " + (v.role === "now" ? "now" : v.role === "del" ? "del" : ""));
            const cbtn = el("button", "iconbtn ver__copy fr", svg("copy"));
            cbtn.setAttribute("aria-label", "Copy this version");
            cbtn.addEventListener("click", (e) => { e.stopPropagation(); copyText(v.text, cbtn); });
            ve.innerHTML = `<div class="ver__head"><span class="ver__label">${esc(v.label)}</span><span class="ver__time">${esc(v.time)}</span></div><div class="ver__text">${esc(v.text)}</div>`;
            $(".ver__head", ve).appendChild(cbtn);
            vers.appendChild(ve);
          });
          inner.appendChild(vers); detail.appendChild(inner); card.append(head, detail);
          head.addEventListener("click", () => { const open = card.classList.toggle("open"); head.setAttribute("aria-expanded", String(open)); });
          return card;
        }

        $("#capSearch", toolbar).addEventListener("input", (e) => { q = e.target.value.trim().toLowerCase(); draw(); });
        toolbar.querySelectorAll(".chip").forEach((c) => c.addEventListener("click", () => {
          toolbar.querySelectorAll(".chip").forEach((x) => x.classList.remove("is-on"));
          c.classList.add("is-on"); filter = c.dataset.f; draw();
        }));
        draw();
      },
    },

    /* ---------------- PASSKEY ---------------- */
    passkey: {
      icon: "passkey", title: "Passkey", sub: "The local key that encrypts your captured history",
      render(root) {
        const locked = STORE.vaultLocked;
        const banner = el("div", "banner" + (locked ? " off" : ""));
        banner.innerHTML = `<span class="banner__pulse"></span><div class="banner__text"><div class="banner__title">${locked ? "Vault locked" : "Vault unlocked"}</div><div class="banner__sub">${locked ? "Enter your passkey to read captured history." : "Your history is decrypted for this session."}</div></div>`;
        const lk = el("button", "btn btn--sm " + (locked ? "btn--primary" : "btn--ghost"), svg(locked ? "unlock" : "lock") + `<span>${locked ? "Unlock" : "Lock now"}</span>`);
        lk.addEventListener("click", () => { STORE.vaultLocked = !STORE.vaultLocked; toast(STORE.vaultLocked ? "Vault locked" : "Vault unlocked", "info"); go("passkey"); });
        banner.appendChild(lk);
        root.appendChild(banner);

        const block = el("div", "block");
        block.innerHTML = `<div class="block__head"><span class="block__title">Change passkey</span></div>`;
        const card = el("div", "card card--pad");
        card.innerHTML =
          `<div class="field"><label class="field__label" for="pkNew">New passkey</label><div class="field__wrap"><input class="input input--pwd" type="password" id="pkNew" placeholder="At least 8 characters" autocomplete="new-password"><button class="field__eye fr" id="pkEye" type="button" aria-label="Show passkey">${svg("eye")}</button></div><div class="meter"><div class="meter__fill" id="pkMeter"></div></div><div class="meter__label" id="pkMeterLabel">Use a long, memorable phrase.</div></div>` +
          `<div class="field"><label class="field__label" for="pkConfirm">Confirm passkey</label><input class="input" type="password" id="pkConfirm" placeholder="Re-enter passkey" autocomplete="new-password"></div>` +
          `<button class="btn btn--primary" id="pkSave" disabled>${svg("check")}<span>Update passkey</span></button>`;
        block.appendChild(card);
        root.appendChild(block);
        root.appendChild(el("div", "notice notice--info", `${svg("lock")}<div>Your passkey never leaves this device. It unlocks the SQLCipher database that stores your history — there is no cloud copy and no recovery if you forget it.</div>`));

        const nw = $("#pkNew", card), cf = $("#pkConfirm", card), save = $("#pkSave", card);
        const meter = $("#pkMeter", card), mlabel = $("#pkMeterLabel", card), eye = $("#pkEye", card);
        function strength(v) { let s = 0; if (v.length >= 8) s++; if (v.length >= 12) s++; if (/[A-Z]/.test(v) && /[a-z]/.test(v)) s++; if (/\d/.test(v)) s++; if (/[^A-Za-z0-9]/.test(v)) s++; return Math.min(s, 4); }
        function refresh() {
          const v = nw.value, s = strength(v);
          const pct = [6, 30, 55, 80, 100][s];
          const col = ["var(--red)", "var(--red)", "var(--amber)", "var(--green-deep)", "var(--green)"][s];
          const lab = ["Too short", "Weak", "Fair", "Strong", "Excellent"][s];
          meter.style.width = pct + "%"; meter.style.background = col;
          mlabel.textContent = v ? `Strength: ${lab}` : "Use a long, memorable phrase.";
          save.disabled = !(v.length >= 8 && v === cf.value);
        }
        nw.addEventListener("input", refresh); cf.addEventListener("input", refresh);
        eye.addEventListener("click", () => { const show = nw.type === "password"; nw.type = show ? "text" : "password"; eye.innerHTML = svg(show ? "eye-off" : "eye"); });
        save.addEventListener("click", () => { toast("Passkey updated", "ok"); nw.value = cf.value = ""; refresh(); });
      },
    },

    /* ---------------- IMPORT / EXPORT ---------------- */
    importexport: {
      icon: "importexport", title: "Import / Export", sub: "Back up your captured history or restore from a file",
      render(root) {
        let fmt = "rewind";
        const exp = el("div", "block");
        exp.innerHTML = `<div class="block__head"><span class="block__title">Export</span></div>`;
        const card = el("div", "card card--pad");
        const optset = el("div", "optset");
        [
          { id: "rewind", t: "Encrypted archive (.rewind)", s: "Recommended — fully encrypted with your passkey", tag: '<span class="tag tag--ok">Secure</span>' },
          { id: "json", t: "JSON", s: "Readable structured data for developers" },
          { id: "csv", t: "CSV", s: "Spreadsheet-friendly, one row per version" },
        ].forEach((o) => {
          const opt = el("button", "opt fr" + (o.id === fmt ? " is-on" : ""));
          opt.type = "button"; opt.dataset.f = o.id;
          opt.innerHTML = `<span class="opt__radio"></span><div class="opt__body"><div class="opt__title">${esc(o.t)}</div><div class="opt__sub">${esc(o.s)}</div></div>` + (o.tag ? `<span class="opt__tag">${o.tag}</span>` : "");
          opt.addEventListener("click", () => { fmt = o.id; optset.querySelectorAll(".opt").forEach((x) => x.classList.remove("is-on")); opt.classList.add("is-on"); });
          optset.appendChild(opt);
        });
        card.appendChild(optset);
        const expBtn = el("button", "btn btn--primary", svg("download") + "<span>Export history</span>");
        expBtn.style.marginTop = "16px";
        expBtn.addEventListener("click", () => { toast(`Exported ${STORE.messages.length} messages as ${fmt.toUpperCase()}`, "ok"); });
        card.appendChild(expBtn);
        exp.appendChild(card);
        root.appendChild(exp);

        const imp = el("div", "block");
        imp.innerHTML = `<div class="block__head"><span class="block__title">Import</span></div>`;
        const dz = el("button", "dropzone fr");
        dz.type = "button";
        dz.innerHTML = `<div class="dropzone__icon">${svg("upload")}</div><div class="dropzone__title">Drop a backup here or <b>browse</b></div><div class="dropzone__sub">.rewind, .json or .csv — merged into your local vault</div>`;
        const file = el("input"); file.type = "file"; file.accept = ".rewind,.json,.csv"; file.style.display = "none";
        dz.addEventListener("click", () => file.click());
        file.addEventListener("change", () => { if (file.files[0]) toast(`Importing “${file.files[0].name}”…`, "info"), setTimeout(() => toast("Backup merged into vault", "ok"), 1100); });
        ["dragover", "dragenter"].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add("drag"); }));
        ["dragleave", "drop"].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove("drag"); }));
        dz.addEventListener("drop", (e) => { const f = e.dataTransfer && e.dataTransfer.files[0]; if (f) { toast(`Importing “${f.name}”…`, "info"); setTimeout(() => toast("Backup merged into vault", "ok"), 1100); } });
        imp.appendChild(dz); imp.appendChild(file);
        imp.appendChild(el("div", "notice notice--warn", `${svg("alert")}<div>Importing <b>merges</b> versions into your existing history. Duplicate versions are skipped automatically.</div>`));
        root.appendChild(imp);
      },
    },

    /* ---------------- ABOUT ---------------- */
    about: {
      icon: "about", title: "About", sub: "Version, safety model and links",
      render(root) {
        const hero = el("div", "about-hero");
        hero.innerHTML = `<div class="about-hero__mark">${svg("rewind")}</div><div><div class="about-hero__name">WhatsApp Rewind</div>` +
          `<div class="about-hero__meta"><span>Version 0.3.0</span><span class="dot"></span><span>dev build</span><span class="dot"></span><span>Windows</span></div></div>`;
        root.appendChild(hero);

        const block = el("div", "block");
        block.innerHTML = `<div class="block__head"><span class="block__title">Safety model</span></div>`;
        const list = el("div", "safelist");
        [
          "Never modifies WhatsApp files or binaries",
          "Never injects DLLs or patches the WhatsApp process",
          "Never writes to WhatsApp's own databases",
          "Never stores media — text history only",
          "All captured data stays encrypted, on this PC",
        ].forEach((s) => list.appendChild(el("div", "safe", `<span class="safe__check">${svg("check")}</span><span>${esc(s)}</span>`)));
        block.appendChild(list);
        root.appendChild(block);

        const links = el("div", "linkrow");
        [
          { icon: "github", t: "GitHub repository" },
          { icon: "external", t: "Report an issue" },
          { icon: "shield", t: "Privacy policy" },
        ].forEach((l) => { const b = el("button", "btn btn--ghost", svg(l.icon) + `<span>${esc(l.t)}</span>`); b.addEventListener("click", () => toast("Opening in your browser…", "info")); links.appendChild(b); });
        root.appendChild(links);
        root.appendChild(el("div", "notice notice--info", `${svg("info")}<div>WhatsApp Rewind is an independent tool and is not affiliated with or endorsed by WhatsApp or Meta.</div>`));
      },
    },
  };

  /* =========================================================
     Delete-extension flow (confirm modal)
     ========================================================= */
  function confirmDelete() {
    openModal({
      icon: "trash", danger: true, title: "Remove WhatsApp Rewind?",
      body: `This permanently deletes <b>all ${STORE.messages.length} locally captured messages</b> and the encrypted vault. This cannot be undone.`,
      requireText: "DELETE", confirmLabel: "Delete everything",
      onConfirm() {
        STORE.messages = []; STORE.stats = { captured: 0, edits: 0, deletes: 0, storage: "0 MB" };
        toast("All Rewind data deleted", "danger");
        renderMenu($("#searchInput").value || "");
        go("welcome");
      },
    });
  }

  /* =========================================================
     Extension on/off
     ========================================================= */
  function setEnabled(on) {
    STORE.enabled = on;
    const tg = $("#extToggle");
    tg.classList.toggle("is-on", on);
    tg.setAttribute("aria-checked", String(on));
    toast(on ? "Extension enabled" : "Extension paused", on ? "ok" : "info");
    if (currentId && currentId !== "welcome") go(currentId);
  }

  /* =========================================================
     Responsive nav (mobile drawer)
     ========================================================= */
  const app = $("#app");
  function openNav() { if (window.innerWidth <= 860) app.classList.add("nav-open"); }
  function closeNav() { app.classList.remove("nav-open"); }
  content.addEventListener("click", (e) => { if (app.classList.contains("nav-open") && !e.target.closest(".sidebar")) closeNav(); }, true);

  /* =========================================================
     Wire static controls
     ========================================================= */
  $("#extToggle").addEventListener("click", () => setEnabled(!STORE.enabled));

  const searchInput = $("#searchInput");
  const searchClear = $("#searchClear");
  searchInput.addEventListener("input", () => {
    searchClear.classList.toggle("show", !!searchInput.value);
    renderMenu(searchInput.value);
  });
  searchClear.addEventListener("click", () => { searchInput.value = ""; searchClear.classList.remove("show"); renderMenu(""); searchInput.focus(); });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (scrim.classList.contains("show")) return; // modal handles its own esc
      if (app.classList.contains("nav-open")) { closeNav(); return; }
      if (document.activeElement === searchInput && searchInput.value) { searchInput.value = ""; searchClear.classList.remove("show"); renderMenu(""); }
    }
  });

  /* =========================================================
     Hash routing (deep-link / back button)
     ========================================================= */
  let suppressHash = false;
  window.addEventListener("hashchange", () => {
    if (suppressHash) { suppressHash = false; return; }
    const id = location.hash.replace("#", "");
    if (ROUTABLE.has(id) && id !== currentId) go(id);
  });

  /* =========================================================
     Boot
     ========================================================= */
  buildRail();
  renderMenu("");
  const initial = location.hash.replace("#", "");
  go(ROUTABLE.has(initial) ? initial : "welcome");
})();
