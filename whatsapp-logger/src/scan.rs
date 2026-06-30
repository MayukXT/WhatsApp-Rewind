use crate::models::BubbleSnapshot;
use crate::storage::Store;
use anyhow::{Context, Result};
use futures_util::{SinkExt, StreamExt};
use serde_json::json;
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio_tungstenite::{connect_async, tungstenite::protocol::Message};

const WHATSAPP_PACKAGE_PREFIX: &str = "5319275A.WhatsAppDesktop_";
const WHATSAPP_PACKAGE_ID: &str = "5319275A.WhatsAppDesktop_cv1g1gvanyjgm";
const DEVTOOLS_ACTIVE_PORT_FILE: &str = "DevToolsActivePort";
const LEGACY_DEBUG_PORT: u16 = 9222;

pub struct ScanEngine {
    store: Arc<Mutex<Store>>,
}

impl ScanEngine {
    pub fn new(store: Store) -> Self {
        Self {
            store: Arc::new(Mutex::new(store)),
        }
    }

    pub fn prune(&self) -> Result<(usize, usize)> {
        let store = self.store.lock().unwrap();
        store.prune()
    }

    pub async fn run_loop(&self) -> Result<()> {
        tracing::info!("Starting resilient WhatsApp WebView2 attach loop...");

        loop {
            let ws_url = match self.resolve_ws_url_with_retry().await {
                Ok(url) => url,
                Err(e) => {
                    tracing::warn!(
                        err = %e,
                        "WhatsApp debugger target is not ready. Keep WhatsApp open; retrying in 2s"
                    );
                    tokio::time::sleep(Duration::from_secs(2)).await;
                    continue;
                }
            };

            tracing::info!(%ws_url, "Connecting to debugger WebSocket...");
            match self.connect_and_listen(ws_url).await {
                Ok(()) => tracing::warn!("Debugger session ended; reconnecting"),
                Err(e) => {
                    tracing::warn!(err = %e, "Debugger session failed; reconnecting");
                }
            }
            tokio::time::sleep(Duration::from_millis(700)).await;
        }
    }

    async fn resolve_ws_url_with_retry(&self) -> Result<String> {
        let mut attempts = 0;
        let max_attempts = 30;
        loop {
            attempts += 1;
            match find_whatsapp_ws_url().await {
                Ok(url) => return Ok(url),
                Err(e) => {
                    if attempts >= max_attempts {
                        return Err(anyhow::anyhow!(
                            "WhatsApp page target not found in CDP target list after {} attempts: {}",
                            max_attempts,
                            e
                        ));
                    }
                    tracing::debug!(
                        "WhatsApp target not found (attempt {}/{}). Retrying in 1s...",
                        attempts,
                        max_attempts
                    );
                    let delay = if attempts <= 10 {
                        Duration::from_millis(250)
                    } else if attempts <= 20 {
                        Duration::from_millis(750)
                    } else {
                        Duration::from_millis(1500)
                    };
                    tokio::time::sleep(delay).await;
                }
            }
        }
    }

    async fn connect_and_listen(&self, ws_url: String) -> Result<()> {
        let mut last_error = None;
        for attempt in 1..=8 {
            match connect_async(&ws_url).await {
                Ok((stream, _)) => {
                    tracing::info!("WebSocket connection established.");
                    return self.listen_session(stream).await;
                }
                Err(e) => {
                    last_error = Some(e);
                    tracing::debug!(
                        "WebSocket handshake attempt {} failed. Retrying...",
                        attempt
                    );
                    tokio::time::sleep(Duration::from_millis(250 * attempt)).await;
                }
            }
        }

        Err(anyhow::anyhow!(
            "failed to establish debugger websocket connection: {}",
            last_error
                .map(|e| e.to_string())
                .unwrap_or_else(|| "unknown error".to_string())
        ))
    }

    async fn listen_session(
        &self,
        ws_stream: tokio_tungstenite::WebSocketStream<
            tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
        >,
    ) -> Result<()> {
        let (mut write, mut read) = ws_stream.split();
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<String>();

        let writer_handle = tokio::spawn(async move {
            while let Some(msg_text) = rx.recv().await {
                if let Err(e) = write.send(Message::Text(msg_text)).await {
                    tracing::error!(err = %e, "Failed to write WS message");
                    break;
                }
            }
        });

        // 1. Add binding
        tracing::info!("Registering binding whatsappLoggerBinding...");
        tx.send(
            json!({
                "id": 1,
                "method": "Runtime.addBinding",
                "params": { "name": "whatsappLoggerBinding" }
            })
            .to_string(),
        )
        .map_err(|e| anyhow::anyhow!("send error: {}", e))?;

        // 2. Load the embedded WA-JS bundle. Baked into the binary at compile
        // time (like listener.js below) so the logger is fully self-contained:
        // it needs no source tree at runtime and survives being moved/renamed.
        let wa_js_content = include_str!("wppconnect-wa.js");

        // 3. Register WA-JS on new documents
        tracing::info!("Registering WA-JS on new document evaluations...");
        tx.send(
            json!({
                "id": 2,
                "method": "Page.addScriptToEvaluateOnNewDocument",
                "params": { "source": wa_js_content }
            })
            .to_string(),
        )
        .map_err(|e| anyhow::anyhow!("send error: {}", e))?;

        // 4. Register listener on new documents
        let listener_script = include_str!("listener.js");
        tx.send(
            json!({
                "id": 3,
                "method": "Page.addScriptToEvaluateOnNewDocument",
                "params": { "source": listener_script }
            })
            .to_string(),
        )
        .map_err(|e| anyhow::anyhow!("send error: {}", e))?;

        // 5. Evaluate WA-JS immediately in case page is already loaded
        tracing::info!("Evaluating WA-JS immediately...");
        tx.send(
            json!({
                "id": 4,
                "method": "Runtime.evaluate",
                "params": {
                    "expression": wa_js_content,
                    "awaitPromise": true
                }
            })
            .to_string(),
        )
        .map_err(|e| anyhow::anyhow!("send error: {}", e))?;

        // 6. Evaluate listener immediately in case page is already loaded
        tracing::info!("Evaluating event listeners immediately...");
        tx.send(
            json!({
                "id": 5,
                "method": "Runtime.evaluate",
                "params": {
                    "expression": listener_script
                }
            })
            .to_string(),
        )
        .map_err(|e| anyhow::anyhow!("send error: {}", e))?;

        tracing::info!("Listening for events on WebView2...");

        while let Some(msg) = read.next().await {
            let msg = msg?;
            if let Message::Text(text) = msg {
                self.handle_cdp_message(&text, tx.clone()).await;
            }
        }

        writer_handle.abort();
        Ok(())
    }

    async fn handle_cdp_message(&self, text: &str, tx: tokio::sync::mpsc::UnboundedSender<String>) {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(text) {
            if let Some(method) = v.get("method").and_then(|m| m.as_str()) {
                if method == "Runtime.bindingCalled" {
                    if let Some(payload_str) = v
                        .get("params")
                        .and_then(|p| p.get("payload"))
                        .and_then(|pl| pl.as_str())
                    {
                        if let Err(e) = self.process_binding_event(payload_str, tx).await {
                            tracing::error!(err = %e, payload = %payload_str, "failed to process event");
                        }
                    }
                }
            }
        }
    }

    async fn process_binding_event(
        &self,
        payload_str: &str,
        tx: tokio::sync::mpsc::UnboundedSender<String>,
    ) -> Result<()> {
        let payload: serde_json::Value = serde_json::from_str(payload_str)?;
        let event = payload.get("event").and_then(|e| e.as_str()).unwrap_or("");

        let store = self.store.clone();

        match event {
            "new" => {
                let id = payload
                    .get("id")
                    .and_then(|i| i.as_str())
                    .context("missing message id")?
                    .to_string();
                let chat_id = payload
                    .get("chatId")
                    .and_then(|i| i.as_str())
                    .context("missing chatId")?
                    .to_string();
                let sender = payload
                    .get("sender")
                    .and_then(|i| i.as_str())
                    .context("missing sender")?
                    .to_string();
                let body = payload
                    .get("body")
                    .and_then(|i| i.as_str())
                    .unwrap_or("")
                    .to_string();
                let t = payload.get("t").and_then(|t| t.as_i64()).unwrap_or(0);

                let snapshot = BubbleSnapshot {
                    id: id.clone(),
                    chat_id,
                    sender,
                    text: body,
                    timestamp_text: t.to_string(),
                };

                let store = store.lock().unwrap();
                store.upsert_live(&snapshot)?;
                tracing::info!(id = %id, "new message captured via CDP");
            }
            "edit" => {
                let id = payload
                    .get("id")
                    .and_then(|i| i.as_str())
                    .context("missing message id")?
                    .to_string();
                let chat_id = payload
                    .get("chatId")
                    .and_then(|i| i.as_str())
                    .context("missing chatId")?
                    .to_string();
                let sender = payload
                    .get("sender")
                    .and_then(|i| i.as_str())
                    .context("missing sender")?
                    .to_string();
                let body = payload
                    .get("body")
                    .and_then(|i| i.as_str())
                    .unwrap_or("")
                    .to_string();
                let t = payload.get("t").and_then(|t| t.as_i64()).unwrap_or(0);

                let snapshot = BubbleSnapshot {
                    id: id.clone(),
                    chat_id,
                    sender,
                    text: body,
                    timestamp_text: t.to_string(),
                };

                let store = store.lock().unwrap();
                let old_text = match store._get_text(&id)? {
                    Some(t) => t,
                    None => "Unknown (sent before logger started)".to_string(),
                };

                store.mark_edited(&snapshot, &old_text)?;
                tracing::info!(id = %id, "message edit captured via CDP");
            }
            "revoke" => {
                let id = payload
                    .get("id")
                    .and_then(|i| i.as_str())
                    .context("missing message id")?
                    .to_string();

                let store = store.lock().unwrap();
                store.mark_deleted(&id)?;
                tracing::info!(id = %id, "message deletion captured via CDP");
            }
            "get_history" => {
                let request_id = payload
                    .get("requestId")
                    .and_then(|r| r.as_str())
                    .context("missing requestId")?
                    .to_string();
                let message_id = payload
                    .get("messageId")
                    .and_then(|m| m.as_str())
                    .context("missing messageId")?
                    .to_string();

                let store = store.lock().unwrap();
                let history = store.get_message_history(&message_id)?;

                let history_json = serde_json::to_string(&history)?;
                let js_expr = format!(
                    "if (window.whatsappLoggerBindingCallbacks && window.whatsappLoggerBindingCallbacks.has('{}')) {{ \
                        const cb = window.whatsappLoggerBindingCallbacks.get('{}'); \
                        window.whatsappLoggerBindingCallbacks.delete('{}'); \
                        cb.resolve({}); \
                    }}",
                    request_id, request_id, request_id, history_json
                );

                let eval_id = 10000 + (chrono::Utc::now().timestamp_millis() % 50000) as u64;
                let evaluate_payload = json!({
                    "id": eval_id,
                    "method": "Runtime.evaluate",
                    "params": {
                        "expression": js_expr
                    }
                })
                .to_string();

                let _ = tx.send(evaluate_payload);
            }
            "get_overview" => {
                let request_id = payload
                    .get("requestId")
                    .and_then(|r| r.as_str())
                    .context("missing requestId")?
                    .to_string();

                let store = store.lock().unwrap();
                let overview = store.get_overview(50)?;

                let overview_json = serde_json::to_string(&overview)?;
                let js_expr = format!(
                    "if (window.whatsappLoggerBindingCallbacks && window.whatsappLoggerBindingCallbacks.has('{}')) {{ \
                        const cb = window.whatsappLoggerBindingCallbacks.get('{}'); \
                        window.whatsappLoggerBindingCallbacks.delete('{}'); \
                        cb.resolve({}); \
                    }}",
                    request_id, request_id, request_id, overview_json
                );

                let eval_id = 10000 + (chrono::Utc::now().timestamp_millis() % 50000) as u64;
                let evaluate_payload = json!({
                    "id": eval_id,
                    "method": "Runtime.evaluate",
                    "params": {
                        "expression": js_expr
                    }
                })
                .to_string();

                let _ = tx.send(evaluate_payload);
            }
            "export_history" => {
                let request_id = payload
                    .get("requestId")
                    .and_then(|r| r.as_str())
                    .context("missing requestId")?
                    .to_string();

                let messages = {
                    let store = store.lock().unwrap();
                    store.export_all()?
                };
                let export = json!({
                    "app": "WhatsApp Rewind",
                    "format": "rewind-history-v1",
                    "exported_at": chrono::Utc::now().to_rfc3339(),
                    "count": messages.len(),
                    "messages": messages,
                });
                let export_json = serde_json::to_string(&export)?;
                let js_expr = format!(
                    "if (window.whatsappLoggerBindingCallbacks && window.whatsappLoggerBindingCallbacks.has('{}')) {{ \
                        const cb = window.whatsappLoggerBindingCallbacks.get('{}'); \
                        window.whatsappLoggerBindingCallbacks.delete('{}'); \
                        cb.resolve({}); \
                    }}",
                    request_id, request_id, request_id, export_json
                );

                let eval_id = 10000 + (chrono::Utc::now().timestamp_millis() % 50000) as u64;
                let evaluate_payload = json!({
                    "id": eval_id,
                    "method": "Runtime.evaluate",
                    "params": { "expression": js_expr }
                })
                .to_string();

                let _ = tx.send(evaluate_payload);
            }
            "clear_all" => {
                let request_id = payload
                    .get("requestId")
                    .and_then(|r| r.as_str())
                    .context("missing requestId")?
                    .to_string();

                let removed = {
                    let store = store.lock().unwrap();
                    store.clear_all()?
                };
                tracing::info!(removed, "local vault cleared from settings panel");

                let result_json = json!({ "ok": true, "removed": removed }).to_string();
                let js_expr = format!(
                    "if (window.whatsappLoggerBindingCallbacks && window.whatsappLoggerBindingCallbacks.has('{}')) {{ \
                        const cb = window.whatsappLoggerBindingCallbacks.get('{}'); \
                        window.whatsappLoggerBindingCallbacks.delete('{}'); \
                        cb.resolve({}); \
                    }}",
                    request_id, request_id, request_id, result_json
                );

                let eval_id = 10000 + (chrono::Utc::now().timestamp_millis() % 50000) as u64;
                let evaluate_payload = json!({
                    "id": eval_id,
                    "method": "Runtime.evaluate",
                    "params": { "expression": js_expr }
                })
                .to_string();

                let _ = tx.send(evaluate_payload);
            }
            _ => {
                tracing::warn!(%event, "unknown binding event type");
            }
        }

        Ok(())
    }
}

#[derive(Clone, Debug)]
struct DebuggerEndpoint {
    base_url: String,
    source: DebuggerEndpointSource,
}

#[derive(Clone, Debug)]
enum DebuggerEndpointSource {
    WhatsAppUserData(PathBuf),
    LegacyFixedPort,
}

impl DebuggerEndpoint {
    fn is_whatsapp_owned(&self) -> bool {
        matches!(self.source, DebuggerEndpointSource::WhatsAppUserData(_))
    }

    fn label(&self) -> String {
        match &self.source {
            DebuggerEndpointSource::WhatsAppUserData(path) => {
                format!("WhatsApp DevToolsActivePort at {}", path.display())
            }
            DebuggerEndpointSource::LegacyFixedPort => {
                format!("legacy fixed port {}", LEGACY_DEBUG_PORT)
            }
        }
    }
}

async fn find_whatsapp_ws_url() -> Result<String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_millis(900))
        .build()?;

    let endpoints = discover_debugger_endpoints();
    let mut diagnostics = Vec::new();

    for endpoint in endpoints {
        tracing::debug!(
            base_url = %endpoint.base_url,
            source = %endpoint.label(),
            "checking WebView2 debugger endpoint"
        );

        match inspect_debugger_endpoint(&client, &endpoint).await {
            Ok(ws_url) => {
                tracing::info!(
                    base_url = %endpoint.base_url,
                    source = %endpoint.label(),
                    "resolved WhatsApp debugger endpoint"
                );
                return Ok(ws_url);
            }
            Err(e) => {
                diagnostics.push(format!("{}: {}", endpoint.label(), e));
            }
        }
    }

    anyhow::bail!(
        "WhatsApp page target not found in any WebView2 debugger endpoint. {}",
        if diagnostics.is_empty() {
            "No debugger endpoints were discoverable. Restart WhatsApp after installing the app-specific WebView2 registry override.".to_string()
        } else {
            diagnostics.join(" | ")
        }
    )
}

async fn inspect_debugger_endpoint(
    client: &reqwest::Client,
    endpoint: &DebuggerEndpoint,
) -> Result<String> {
    let list_url = format!("{}/json/list", endpoint.base_url);
    let resp = client
        .get(&list_url)
        .send()
        .await
        .with_context(|| format!("debugger endpoint is unreachable at {}", list_url))?;

    if !resp.status().is_success() {
        anyhow::bail!(
            "debugger endpoint returned HTTP {} at {}",
            resp.status(),
            list_url
        );
    }

    let targets: Vec<serde_json::Value> = resp.json().await?;
    let mut seen_pages = Vec::new();
    let mut first_page_ws = None;

    for target in targets {
        let t_type = target.get("type").and_then(|v| v.as_str()).unwrap_or("");
        if t_type == "page" {
            let title = target.get("title").and_then(|v| v.as_str()).unwrap_or("");
            let url = target.get("url").and_then(|v| v.as_str()).unwrap_or("");
            seen_pages.push(format!("title='{}' url='{}'", title, url));

            if let Some(ws_url) = target.get("webSocketDebuggerUrl").and_then(|v| v.as_str()) {
                if is_whatsapp_target(title, url) {
                    return Ok(ws_url.to_string());
                }

                if endpoint.is_whatsapp_owned() && first_page_ws.is_none() {
                    first_page_ws = Some(ws_url.to_string());
                }
            }
        }
    }

    if let Some(ws_url) = first_page_ws {
        tracing::warn!(
            base_url = %endpoint.base_url,
            seen_pages = %format_seen_pages(&seen_pages),
            "using WhatsApp-owned debugger endpoint even though the page title/url did not include WhatsApp"
        );
        return Ok(ws_url);
    }

    if matches!(endpoint.source, DebuggerEndpointSource::LegacyFixedPort)
        && seen_pages
            .iter()
            .any(|page| page.contains("Widgets") || page.contains("windows.msn.com"))
    {
        anyhow::bail!(
            "fixed port {} is owned by another WebView2 app. Seen pages: {}",
            LEGACY_DEBUG_PORT,
            format_seen_pages(&seen_pages)
        );
    }

    anyhow::bail!(
        "WhatsApp page target not found. Seen pages: {}",
        format_seen_pages(&seen_pages)
    )
}

fn discover_debugger_endpoints() -> Vec<DebuggerEndpoint> {
    let mut endpoints = Vec::new();
    let mut seen = BTreeSet::new();

    for user_data_dir in whatsapp_user_data_dirs() {
        match read_devtools_port(&user_data_dir) {
            Some(port) => {
                let base_url = format!("http://127.0.0.1:{}", port);
                if seen.insert(base_url.clone()) {
                    endpoints.push(DebuggerEndpoint {
                        base_url,
                        source: DebuggerEndpointSource::WhatsAppUserData(user_data_dir),
                    });
                }
            }
            None => {
                tracing::debug!(
                    path = %user_data_dir.join(DEVTOOLS_ACTIVE_PORT_FILE).display(),
                    "WhatsApp DevToolsActivePort not available yet"
                );
            }
        }
    }

    let legacy_url = format!("http://127.0.0.1:{}", LEGACY_DEBUG_PORT);
    if seen.insert(legacy_url.clone()) {
        endpoints.push(DebuggerEndpoint {
            base_url: legacy_url,
            source: DebuggerEndpointSource::LegacyFixedPort,
        });
    }

    endpoints
}

fn whatsapp_user_data_dirs() -> Vec<PathBuf> {
    let Some(local_app_data) = std::env::var_os("LOCALAPPDATA") else {
        return Vec::new();
    };

    let packages_dir = PathBuf::from(local_app_data).join("Packages");
    let mut dirs = BTreeSet::new();

    let known_dir = packages_dir
        .join(WHATSAPP_PACKAGE_ID)
        .join("LocalCache")
        .join("EBWebView");
    if known_dir.exists() {
        dirs.insert(known_dir);
    }

    if let Ok(entries) = std::fs::read_dir(&packages_dir) {
        for entry in entries.flatten() {
            let file_name = entry.file_name();
            let package_name = file_name.to_string_lossy();
            if package_name.starts_with(WHATSAPP_PACKAGE_PREFIX) {
                let dir = entry.path().join("LocalCache").join("EBWebView");
                if dir.exists() {
                    dirs.insert(dir);
                }
            }
        }
    }

    dirs.into_iter().collect()
}

fn read_devtools_port(user_data_dir: &Path) -> Option<u16> {
    let port_file = user_data_dir.join(DEVTOOLS_ACTIVE_PORT_FILE);
    let text = std::fs::read_to_string(port_file).ok()?;
    let port = text.lines().next()?.trim().parse::<u16>().ok()?;
    (port > 0).then_some(port)
}

fn is_whatsapp_target(title: &str, url: &str) -> bool {
    let haystack = format!("{} {}", title, url).to_ascii_lowercase();
    haystack.contains("whatsapp") || haystack.contains("web.whatsapp.com")
}

fn format_seen_pages(seen_pages: &[String]) -> String {
    if seen_pages.is_empty() {
        "(none)".to_string()
    } else {
        seen_pages.join("; ")
    }
}
