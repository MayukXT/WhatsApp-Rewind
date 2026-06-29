// WhatsApp Message History Viewer Prototype - Integrated Flow v2

// Mock Database Representation
const MOCK_MESSAGES = [
    {
        id: "msg_1",
        sender: "Maa",
        text: "This message was deleted",
        time: "9:19 pm",
        status: "deleted",
        db_captured_at: "Today, 9:19:12 pm",
        db_logged_at: "Today, 9:19:13 pm",
        history: {
            status: "deleted",
            current_text: "Are you coming home for dinner? I made your favorite dessert.",
            edits: []
        }
    },
    {
        id: "msg_2",
        sender: "Maa",
        text: "This message was deleted",
        time: "9:20 pm",
        status: "deleted",
        db_captured_at: "Today, 9:20:01 pm",
        db_logged_at: "Today, 9:20:02 pm",
        history: {
            status: "deleted",
            current_text: "Let me know when you leave the office.",
            edits: []
        }
    },
    {
        id: "msg_3",
        sender: "Maa",
        text: "Hi",
        time: "9:24 pm",
        status: "live",
        history: null
    },
    {
        id: "msg_4",
        sender: "Maa",
        text: "No",
        time: "9:24 pm",
        status: "edited",
        db_captured_at: "Today, 9:22:15 pm",
        db_logged_at: "Today, 9:22:16 pm",
        history: {
            status: "edited",
            current_text: "No",
            edits: [
                { version: 1, text: "I'm heading out now.", edited_at: "9:22 pm", captured_at: "Today, 9:22:15 pm" },
                { version: 2, text: "Wait, actually yes I am", edited_at: "9:23 pm", captured_at: "Today, 9:23:42 pm" }
            ]
        }
    },
    {
        id: "msg_5",
        sender: "Maa",
        text: "This message was deleted",
        time: "9:24 pm",
        status: "deleted",
        db_captured_at: "Today, 9:24:45 pm",
        db_logged_at: "Today, 9:24:46 pm",
        history: {
            status: "deleted",
            current_text: "Can you buy some fruits?",
            edits: []
        }
    },
    {
        id: "msg_6",
        sender: "Maa",
        text: "This message was deleted",
        time: "9:25 pm",
        status: "deleted",
        db_captured_at: "Today, 9:25:21 pm",
        db_logged_at: "Today, 9:25:22 pm",
        history: {
            status: "deleted",
            current_text: "Apples and bananas please",
            edits: []
        }
    },
    {
        id: "msg_7",
        sender: "Maa",
        text: "Hi",
        time: "9:28 pm",
        status: "live",
        history: null
    },
    {
        id: "msg_8",
        sender: "Maa",
        text: "No",
        time: "9:28 pm",
        status: "edited",
        isLoadingState: true, // Special state to simulate loading latency
        db_captured_at: "Today, 9:27:08 pm",
        db_logged_at: "Today, 9:27:09 pm",
        history: {
            status: "edited",
            current_text: "No",
            edits: [
                { version: 1, text: "Are you free?", edited_at: "9:27 pm", captured_at: "Today, 9:27:08 pm" }
            ]
        }
    },
    {
        id: "msg_9",
        sender: "Maa",
        text: "This message was deleted",
        time: "9:28 pm",
        status: "deleted",
        db_captured_at: "Today, 9:28:35 pm",
        db_logged_at: "Today, 9:28:36 pm",
        history: {
            status: "deleted",
            current_text: "Oops, wrong chat!",
            edits: []
        }
    },
    {
        id: "msg_10",
        sender: "Maa",
        text: "This message was deleted",
        time: "9:29 pm",
        status: "deleted",
        db_captured_at: "Today, 9:29:10 pm",
        db_logged_at: "Today, 9:29:11 pm",
        history: {
            status: "deleted",
            current_text: "Call me when you see this.",
            edits: []
        }
    },
    {
        id: "msg_11",
        sender: "Maa",
        text: "This message was deleted",
        time: "9:31 pm",
        status: "deleted",
        db_captured_at: "Today, 9:31:02 pm",
        db_logged_at: "Today, 9:31:03 pm",
        history: {
            status: "deleted",
            current_text: "Are you coming home for dinner? I made your favorite chicken biryani and some parathas. Also, please buy some milk, bread, butter, eggs, and some fresh bananas from the supermarket near the metro station. Don't forget to call me when you reach the station so I can prepare the tea. See you soon!",
            edits: []
        }
    },
    {
        id: "msg_12",
        sender: "Maa",
        text: "Wait, actually, I am home.",
        time: "9:35 pm",
        status: "edited",
        db_captured_at: "Today, 9:35:10 pm",
        db_logged_at: "Today, 9:35:12 pm",
        history: {
            status: "edited",
            current_text: "Wait, actually, I am home.",
            edits: [
                { 
                    version: 1, 
                    text: "I am going to the market now to buy some vegetables and fruits, then I will visit aunt's house for some tea. I should be back by 10 pm. Don't lock the main gate.", 
                    edited_at: "9:32 pm",
                    captured_at: "Today, 9:32:05 pm"
                },
                { 
                    version: 2, 
                    text: "I am going to the market to buy some vegetables. I should be back by 9:30 pm.", 
                    edited_at: "9:34 pm",
                    captured_at: "Today, 9:34:11 pm"
                }
            ]
        }
    }
];

// App State
let messages = [...MOCK_MESSAGES];
let activePopover = null;

// DOM Elements
const chatMessages = document.getElementById("chat-messages");
const messageInput = document.getElementById("message-input");
const sendVoiceBtn = document.getElementById("send-voice-btn");
const micIcon = document.getElementById("mic-icon");
const sendIcon = document.getElementById("send-icon");
const sideDrawer = document.getElementById("side-drawer");
const closeDrawerBtn = document.getElementById("close-drawer-btn");
const drawerContent = document.querySelector(".drawer-content");
const chatMessagesContainer = document.getElementById("chat-messages-container");

// Truncation Helper
function truncate(str, maxLen = 60) {
    return str.length > maxLen ? str.substring(0, maxLen) + '...' : str;
}

// Initialize Application
function init() {
    renderMessages();
    setupEventListeners();
    scrollToBottom();
}

// Render Message Stream
function renderMessages() {
    const dateSeparator = chatMessages.querySelector(".date-separator");
    chatMessages.innerHTML = "";
    chatMessages.appendChild(dateSeparator);

    messages.forEach(msg => {
        const bubble = document.createElement("div");
        bubble.className = `msg-bubble ${msg.sender === "Maa" ? "incoming" : "outgoing"}`;
        bubble.setAttribute("data-id", msg.id);
        
        if (msg.status === "deleted") {
            bubble.classList.add("deleted-msg");
        }

        // Message body template
        let bodyHTML = "";
        if (msg.status === "deleted") {
            bodyHTML = `
                <div class="msg-text">
                    <svg viewBox="0 0 24 24" width="16" height="16" style="fill: var(--text-muted); display: inline; vertical-align: text-bottom; margin-right: 4px;">
                        <path d="M12 2C6.47 2 2 6.47 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/>
                    </svg>
                    This message was deleted
                </div>
            `;
        } else {
            bodyHTML = `<div class="msg-text">${msg.text}</div>`;
        }

        // Meta/Timestamp templates
        let metaHTML = "";
        let readTicks = "";
        if (msg.sender !== "Maa") {
            readTicks = `
                <span class="status-check">
                    <svg viewBox="0 0 16 15" width="16" height="15"><path fill="currentColor" d="M15.01 3.3l-.55-.64-7.85 7.85-3.87-3.87-.55.64 4.42 4.42 8.4-8.4zM9.01 11L8.5 10.5 3.32 5.3l-.55.64 5.74 5.74.5-.68z"></path></svg>
                </span>
            `;
        }

        const editedTag = msg.status === "edited" ? '<span class="msg-edited-badge">Edited</span>' : '';
        
        metaHTML = `
            <div class="msg-meta">
                ${editedTag}
                <span class="msg-time">${msg.time}</span>
                ${readTicks}
            </div>
        `;

        bubble.innerHTML = bodyHTML + metaHTML;

        // Apply Clock History Trigger Button to the metadata section
        if (msg.history) {
            applyHistoryTrigger(bubble, msg);
        }

        chatMessages.appendChild(bubble);
    });
}

// Inject Clock/History Icon Trigger
function applyHistoryTrigger(bubble, msg) {
    const meta = bubble.querySelector(".msg-meta");
    const badge = document.createElement("div");
    badge.className = "whatsapp-logger-badge-btn";
    badge.innerHTML = `
        <svg viewBox="0 0 24 24" width="14" height="14" style="fill: currentColor;">
            <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z"/>
        </svg>
    `;
    badge.setAttribute("title", msg.status === "deleted" ? "View Deletion History" : "View Edit History");
    
    badge.addEventListener("click", (e) => {
        e.stopPropagation();
        if (msg.isLoadingState) {
            simulateLoadingSpinner(badge, () => togglePopover(badge, msg));
        } else {
            togglePopover(badge, msg);
        }
    });
    
    meta.insertBefore(badge, meta.firstChild);
}

// Simulate loading spinner with micro-animations
function simulateLoadingSpinner(badgeBtn, callback) {
    badgeBtn.style.pointerEvents = "none";
    badgeBtn.style.color = "var(--text-active-green)";
    badgeBtn.style.animation = "spin 0.85s linear infinite";
    
    if (!document.getElementById("spin-style-block")) {
        const style = document.createElement("style");
        style.id = "spin-style-block";
        style.innerHTML = "@keyframes spin { 100% { transform: rotate(360deg); } }";
        document.head.appendChild(style);
    }
    
    setTimeout(() => {
        badgeBtn.style.animation = "";
        badgeBtn.style.pointerEvents = "auto";
        callback();
    }, 850);
}

// Helper to format timestamp
function formatTime(isoString) {
    if (!isoString) return '';
    try {
        const date = new Date(isoString);
        let hours = date.getHours();
        let minutes = date.getMinutes();
        const ampm = hours >= 12 ? 'pm' : 'am';
        hours = hours % 12;
        hours = hours ? hours : 12;
        minutes = minutes < 10 ? '0' + minutes : minutes;
        return `${hours}:${minutes} ${ampm}`;
    } catch (e) {
        return '';
    }
}

// Toggle Context Popover (Design B Style)
function togglePopover(badge, msg) {
    if (activePopover && activePopover.badge === badge) {
        closePopover();
        return;
    }
    
    closePopover();
    
    badge.classList.add("active");
    
    const popover = document.createElement("div");
    popover.className = "whatsapp-logger-popover";
    
    const isDeleted = msg.status === "deleted";
    let listHTML = "";
    
    popover.addEventListener('click', (e) => {
        e.stopPropagation();
    });

    if (isDeleted) {
        // Popover shows original deleted text in short format
        listHTML = `
            <div class="whatsapp-logger-popover-item">
                <div class="whatsapp-logger-popover-item-time">Original Message Captured</div>
                <div class="whatsapp-logger-popover-text">${truncate(msg.history.current_text, 65)}</div>
            </div>
            <div class="whatsapp-logger-popover-item">
                <div class="whatsapp-logger-popover-item-time">Deleted at ${msg.time}</div>
                <div class="whatsapp-logger-popover-text" style="color: var(--text-alert-red); font-style: italic;">Deleted by sender</div>
            </div>
        `;
    } else {
        // Popover shows short list of edits
        const liveItem = `
            <div class="whatsapp-logger-popover-item">
                <div class="whatsapp-logger-popover-item-time">Live Message (${msg.time})</div>
                <div class="whatsapp-logger-popover-text">${truncate(msg.text, 65)}</div>
            </div>
        `;
        const editsItems = msg.history.edits.map(edit => `
            <div class="whatsapp-logger-popover-item">
                <div class="whatsapp-logger-popover-item-time">Version ${edit.version} (${edit.edited_at})</div>
                <div class="whatsapp-logger-popover-text">${truncate(edit.text, 65)}</div>
            </div>
        `).join('');
        listHTML = liveItem + editsItems;
    }
    
    popover.innerHTML = `
        <div class="whatsapp-logger-popover-header">${isDeleted ? 'Deletion summary' : 'Edit summary'}</div>
        <div class="whatsapp-logger-popover-list">${listHTML}</div>
        <button class="whatsapp-logger-popover-more-btn" id="popover-action">More Info &rarr;</button>
    `;
    
    document.body.appendChild(popover);
    
    // Position popover right next to the clock icon
    const badgeRect = badge.getBoundingClientRect();
    const popoverRect = popover.getBoundingClientRect();
    
    let top = badgeRect.bottom + window.scrollY + 6;
    let left = badgeRect.right + window.scrollX - popoverRect.width;
    
    if (top + popoverRect.height > window.innerHeight) {
        top = badgeRect.top + window.scrollY - popoverRect.height - 6;
    }
    if (left < 10) {
        left = 10;
    }
    
    popover.style.top = `${top}px`;
    popover.style.left = `${left}px`;
    
    // Popover Action click
    popover.querySelector("#popover-action").addEventListener("click", (e) => {
        e.stopPropagation();
        closePopover();
        openDrawer(msg);
    });
    
    activePopover = {
        element: popover,
        badge: badge
    };
}

// Close Context Popover
function closePopover() {
    if (activePopover) {
        activePopover.element.remove();
        activePopover.badge.classList.remove("active");
        activePopover = null;
    }
}

// Open side details panel (Design C Style with Scrollable Timelines & Inline Read More)
function openDrawer(msg) {
    const isDeleted = msg.status === "deleted";
    drawerContent.innerHTML = "";
    
    // 1. Recovered Text Priority Card (Placed first at the top)
    const priorityCard = document.createElement("div");
    priorityCard.className = "whatsapp-logger-timeline-card";
    priorityCard.style.borderLeft = "4px solid var(--text-active-green)";
    priorityCard.innerHTML = `
        <div class="whatsapp-logger-timeline-card-title">${isDeleted ? 'Recovered Original Message' : 'Current Live Message'}</div>
        <div class="whatsapp-logger-timeline-card-desc" style="font-size: 14.5px; line-height: 1.5; color: var(--text-primary);">
            ${isDeleted ? msg.history.current_text : msg.text}
        </div>
    `;
    drawerContent.appendChild(priorityCard);
    
    // 2. Timeline Card containing the scroll container for edits
    const timelineContainerCard = document.createElement("div");
    timelineContainerCard.className = "whatsapp-logger-timeline-card";
    
    const timelineTitle = document.createElement("div");
    timelineTitle.className = "whatsapp-logger-timeline-card-title";
    timelineTitle.textContent = isDeleted ? "Deletion Timeline" : "Revision Log Timeline";
    timelineContainerCard.appendChild(timelineTitle);
    
    const scrollContainer = document.createElement("div");
    scrollContainer.className = "whatsapp-logger-timeline-scroll";
    
    const timeline = document.createElement("div");
    timeline.className = "whatsapp-logger-timeline-vertical";
    
    let timelineHTML = "";
    if (isDeleted) {
        timelineHTML = `
            <div class="whatsapp-logger-timeline-step">
                <div class="whatsapp-logger-timeline-dot"></div>
                <div class="whatsapp-logger-timeline-step-meta">Deletion Event Detected (${msg.time})</div>
                <div class="whatsapp-logger-timeline-step-text" style="color: var(--text-alert-red); font-style: italic;">
                    Message was deleted by sender.
                </div>
            </div>
            <div class="whatsapp-logger-timeline-step active">
                <div class="whatsapp-logger-timeline-dot"></div>
                <div class="whatsapp-logger-timeline-step-meta">Original Version Captured</div>
                <div class="whatsapp-logger-timeline-step-text-wrapper" data-text="${encodeURIComponent(msg.history.current_text)}"></div>
            </div>
        `;
    } else {
        const liveStep = `
            <div class="whatsapp-logger-timeline-step active">
                <div class="whatsapp-logger-timeline-dot"></div>
                <div class="whatsapp-logger-timeline-step-meta">Current Message (${msg.time})</div>
                <div class="whatsapp-logger-timeline-step-text-wrapper" data-text="${encodeURIComponent(msg.text)}"></div>
            </div>
        `;
        const editsSteps = msg.history.edits.map(edit => `
            <div class="whatsapp-logger-timeline-step">
                <div class="whatsapp-logger-timeline-dot"></div>
                <div class="whatsapp-logger-timeline-step-meta">Edited Version ${edit.version} (${edit.edited_at})</div>
                <div class="whatsapp-logger-timeline-step-text-wrapper" data-text="${encodeURIComponent(edit.text)}"></div>
            </div>
        `).join('');
        timelineHTML = liveStep + editsSteps;
    }
    
    timeline.innerHTML = timelineHTML;
    scrollContainer.appendChild(timeline);
    timelineContainerCard.appendChild(scrollContainer);
    drawerContent.appendChild(timelineContainerCard);

    // Render timeline step texts with "Read More" button if too long
    timeline.querySelectorAll(".whatsapp-logger-timeline-step-text-wrapper").forEach(wrapper => {
        const rawText = decodeURIComponent(wrapper.getAttribute("data-text"));
        const textNode = document.createElement("div");
        textNode.className = "whatsapp-logger-timeline-step-text";
        textNode.textContent = rawText;
        wrapper.appendChild(textNode);
        
        // Truncate preview if string length is > 120 (approx 2 lines)
        if (rawText.length > 120) {
            textNode.classList.add("collapsed");
            
            const btn = document.createElement("button");
            btn.className = "whatsapp-logger-timeline-expand-btn";
            btn.textContent = "Read More";
            
            btn.addEventListener("click", () => {
                const isCollapsed = textNode.classList.contains("collapsed");
                textNode.classList.toggle("collapsed");
                btn.textContent = isCollapsed ? "Read Less" : "Read More";
            });
            wrapper.appendChild(btn);
        }
    });
    
    // 3. Metadata Card (Filtered: Sender, Captured, Logged, Cloud Sync)
    const metaCard = document.createElement("div");
    metaCard.className = "whatsapp-logger-timeline-card";
    
    const capturedTime = msg.history.captured_at ? formatTime(msg.history.captured_at) : msg.time;
    
    metaCard.innerHTML = `
        <div class="whatsapp-logger-timeline-card-title">Message Metadata</div>
        <div style="font-size: 11.5px; color: var(--text-muted); line-height: 1.6;">
            <strong>Sender:</strong> ${msg.sender}<br>
            <strong>Captured At:</strong> Today, ${msg.db_captured_at || 'Today, ' + msg.time}<br>
            <strong>Logged At:</strong> Today, ${msg.db_captured_at || 'Today, ' + msg.time}<br>
            <strong>E2EE Cloud Sync:</strong> Synced (AES-256)
        </div>
    `;
    drawerContent.appendChild(metaCard);
    
    // Slide drawer in using push transition
    sideDrawer.classList.add("open");
    setTimeout(scrollToBottom, 300);
}

function closeDrawer() {
    sideDrawer.classList.remove("open");
}

// Global Event Listeners Setup
function setupEventListeners() {
    document.addEventListener("click", () => {
        closePopover();
    });

    closeDrawerBtn.addEventListener("click", closeDrawer);

    // Message Input text listener
    messageInput.addEventListener("input", () => {
        const val = messageInput.value.trim();
        if (val.length > 0) {
            micIcon.style.display = "none";
            sendIcon.style.display = "block";
        } else {
            micIcon.style.display = "block";
            sendIcon.style.display = "none";
        }
    });

    messageInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
            sendOutgoingMessage();
        }
    });

    sendVoiceBtn.addEventListener("click", () => {
        const val = messageInput.value.trim();
        if (val.length > 0) {
            sendOutgoingMessage();
        }
    });
}

// Append outgoing message
function sendOutgoingMessage() {
    const text = messageInput.value.trim();
    if (text.length === 0) return;

    const now = new Date();
    let hours = now.getHours();
    let minutes = now.getMinutes();
    const ampm = hours >= 12 ? 'pm' : 'am';
    hours = hours % 12;
    hours = hours ? hours : 12;
    minutes = minutes < 10 ? '0' + minutes : minutes;
    const timeStr = `${hours}:${minutes} ${ampm}`;

    const newMsg = {
        id: `msg_custom_${Date.now()}`,
        sender: "Me",
        text: text,
        time: timeStr,
        status: "live",
        history: null
    };

    messages.push(newMsg);
    
    // Clear input
    messageInput.value = "";
    micIcon.style.display = "block";
    sendIcon.style.display = "none";

    renderMessages();
    setTimeout(scrollToBottom, 50);
}

// Helper to keep messages view scrolled down
function scrollToBottom() {
    chatMessagesContainer.scrollTop = chatMessagesContainer.scrollHeight;
}

// Start app
init();
