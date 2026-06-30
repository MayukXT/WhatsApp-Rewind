// Release builds run as a Windows GUI-subsystem binary so no console window
// is ever spawned when WhatsApp launches the logger. Logs still go to the
// `whatsapp-rewind.log` file in the data dir. Debug builds keep the console.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod config;
mod models;
mod scan;
mod storage;

use anyhow::Result;
use clap::Parser;
use scan::ScanEngine;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tracing_subscriber::EnvFilter;
use windows::core::w;
use windows::Win32::Foundation::{CloseHandle, GetLastError, ERROR_ALREADY_EXISTS, HANDLE};
use windows::Win32::System::Threading::CreateMutexW;

#[derive(Clone)]
struct SharedWriter {
    file: Option<std::sync::Arc<std::fs::File>>,
}

impl std::io::Write for SharedWriter {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        let _ = std::io::stdout().write(buf);
        if let Some(ref f) = self.file {
            let mut file_ref = &**f;
            let _ = file_ref.write(buf);
        }
        Ok(buf.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        let _ = std::io::stdout().flush();
        if let Some(ref f) = self.file {
            let mut file_ref = &**f;
            let _ = file_ref.flush();
        }
        Ok(())
    }
}

impl<'a> tracing_subscriber::fmt::writer::MakeWriter<'a> for SharedWriter {
    type Writer = SharedWriter;
    fn make_writer(&self) -> Self::Writer {
        self.clone()
    }
}

fn main() -> Result<()> {
    load_local_env();

    let cfg = config::Config::parse();
    let data_dir = cfg.data_dir();

    // Ensure data directory exists so we can write log file in it
    std::fs::create_dir_all(&data_dir)?;

    let log_path = data_dir.join("whatsapp-rewind.log");
    init_tracing(&cfg.log_level, Some(log_path));

    tracing::info!("WhatsApp Rewind CDP plugin bridge starting");

    let Some(_single_instance) = SingleInstanceGuard::acquire()? else {
        tracing::info!("Another WhatsApp Rewind instance is already running; exiting this launch");
        return Ok(());
    };

    let store = storage::Store::open(&data_dir)?;
    tracing::info!(path = %data_dir.display(), "SQLite store opened");

    let engine = std::sync::Arc::new(ScanEngine::new(store));

    let rt = tokio::runtime::Runtime::new()?;

    rt.block_on(async move {
        let engine_clone = engine.clone();
        let cdp_task = tokio::spawn(async move {
            if let Err(e) = engine_clone.run_loop().await {
                tracing::error!(err = %e, "CDP runner loop stopped");
            }
        });

        let prune_interval = Duration::from_secs(cfg.prune_interval_secs);
        let prune_task = tokio::spawn(async move {
            loop {
                tokio::time::sleep(prune_interval).await;
                match engine.prune() {
                    Ok((n_live, n_edit)) => {
                        if n_live + n_edit > 0 {
                            tracing::info!(
                                pruned_live = n_live,
                                pruned_edit_hist = n_edit,
                                "prune cycle"
                            );
                        }
                    }
                    Err(e) => tracing::error!(err = %e, "prune failed"),
                }
            }
        });

        tokio::select! {
            res = cdp_task => {
                match res {
                    Ok(()) => tracing::info!("CDP runner stopped"),
                    Err(e) => tracing::error!(err = %e, "CDP task panicked"),
                }
                tracing::info!("Logger bridge stopped.");
            }
            _ = prune_task => {}
        }
        Ok::<(), anyhow::Error>(())
    })?;

    Ok(())
}

struct SingleInstanceGuard {
    handle: HANDLE,
}

impl SingleInstanceGuard {
    fn acquire() -> Result<Option<Self>> {
        let handle = unsafe { CreateMutexW(None, true, w!("Local\\WhatsAppRewind"))? };
        let last_error = unsafe { GetLastError() };
        if last_error == ERROR_ALREADY_EXISTS {
            unsafe {
                let _ = CloseHandle(handle);
            }
            return Ok(None);
        }

        Ok(Some(Self { handle }))
    }
}

fn load_local_env() {
    for path in candidate_env_files() {
        if path.exists() {
            let _ = dotenvy::from_path(&path);
        }
    }
}

fn candidate_env_files() -> Vec<PathBuf> {
    let mut paths = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            paths.push(dir.join(".env"));
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        push_unique_path(&mut paths, cwd.join(".env"));
    }
    let manifest_dir = Path::new(env!("CARGO_MANIFEST_DIR"));
    push_unique_path(&mut paths, manifest_dir.join(".env"));
    if let Some(project_root) = manifest_dir.parent() {
        push_unique_path(&mut paths, project_root.join(".env"));
    }
    paths
}

fn push_unique_path(paths: &mut Vec<PathBuf>, path: PathBuf) {
    if !paths.iter().any(|existing| existing == &path) {
        paths.push(path);
    }
}

impl Drop for SingleInstanceGuard {
    fn drop(&mut self) {
        unsafe {
            let _ = CloseHandle(self.handle);
        }
    }
}

fn init_tracing(level: &str, log_path: Option<std::path::PathBuf>) {
    let filter = EnvFilter::new(level);

    let file = log_path.and_then(|path| {
        std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&path)
            .map(std::sync::Arc::new)
            .map_err(|e| {
                eprintln!("Failed to open log file at {}: {}", path.display(), e);
            })
            .ok()
    });

    let writer = SharedWriter { file };

    tracing_subscriber::fmt()
        .with_env_filter(filter)
        .with_writer(writer)
        .with_target(false)
        .init();
}
