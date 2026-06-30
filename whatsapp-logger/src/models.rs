use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum MessageStatus {
    Live,
    Edited,
    Deleted,
    EditedThenDeleted,
}

impl MessageStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Live => "live",
            Self::Edited => "edited",
            Self::Deleted => "deleted",
            Self::EditedThenDeleted => "edited_then_deleted",
        }
    }

    pub fn _parse(s: &str) -> Self {
        match s {
            "edited" => Self::Edited,
            "deleted" => Self::Deleted,
            "edited_then_deleted" => Self::EditedThenDeleted,
            _ => Self::Live,
        }
    }
}

use sha2::{Digest, Sha256};

pub fn _compute_id(chat_id: &str, sender: &str, timestamp: &str, text: &str) -> String {
    let prefix = &text.chars().take(20).collect::<String>();
    let input = format!("{}|{}|{}|{}", chat_id, sender, timestamp, prefix);
    let mut hasher = Sha256::new();
    hasher.update(input.as_bytes());
    let hash = hasher.finalize();
    format!("{:x}", hash)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BubbleSnapshot {
    pub id: String,
    pub chat_id: String,
    pub sender: String,
    pub text: String,
    pub timestamp_text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MessageHistory {
    pub status: String,
    pub current_text: String,
    pub edits: Vec<EditHistoryItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EditHistoryItem {
    pub version: i32,
    pub text: String,
    pub edited_at: String,
}

/// Aggregate view used by the injected settings panel (Surface 2).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Overview {
    pub captured: i64,
    pub edited: i64,
    pub deleted: i64,
    pub recent: Vec<RecentMessage>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecentMessage {
    pub id: String,
    pub chat_id: String,
    pub status: String,
    pub current_text: String,
    pub updated_at: String,
    pub edits: Vec<EditHistoryItem>,
}
