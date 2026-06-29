use clap::Parser;

#[derive(Debug, Clone, Parser)]
#[command(
    name = "whatsapp-rewind",
    about = "Capture WhatsApp Desktop edit/delete history locally and render it inside WhatsApp."
)]
pub struct Config {
    #[arg(long, env = "WHATSAPP_REWIND_DATA_DIR")]
    pub data_dir: Option<String>,

    #[arg(long, default_value = "info", value_parser = ["trace", "debug", "info", "warn", "error"])]
    pub log_level: String,

    #[arg(long, default_value_t = 1000)]
    pub foreground_poll_ms: u64,

    #[arg(long, default_value_t = 5000)]
    pub background_poll_ms: u64,

    #[arg(long, default_value_t = 15 * 60)]
    pub prune_interval_secs: u64,
}

impl Config {
    pub fn data_dir(&self) -> std::path::PathBuf {
        match &self.data_dir {
            Some(d) => std::path::PathBuf::from(d),
            None => std::env::var_os("LOCALAPPDATA")
                .map(std::path::PathBuf::from)
                .unwrap_or_else(|| std::path::PathBuf::from("."))
                .join("WhatsAppRewind"),
        }
    }
}
