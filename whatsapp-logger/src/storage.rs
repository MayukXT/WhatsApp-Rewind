use crate::models::{BubbleSnapshot, MessageStatus};
use anyhow::{bail, Context, Result};
use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use std::path::Path;

pub struct Store {
    conn: Connection,
}

impl Store {
    pub fn open(data_dir: &std::path::Path) -> Result<Self> {
        let passphrase = std::env::var("WHATSAPP_REWIND_DB_PASSPHRASE")
            .context("WHATSAPP_REWIND_DB_PASSPHRASE is not set. Copy .env.example to .env for local development, then set your local passphrase.")?;
        Self::open_encrypted(data_dir, &passphrase)
    }

    pub fn open_encrypted(data_dir: &Path, passphrase: &str) -> Result<Self> {
        if passphrase.trim().is_empty() {
            bail!("database passphrase must not be empty");
        }

        std::fs::create_dir_all(data_dir)
            .with_context(|| format!("creating data dir {:?}", data_dir))?;
        let db_path = data_dir.join("messages.db");

        if db_path.exists() && is_plaintext_sqlite(&db_path)? {
            migrate_plaintext_to_encrypted(&db_path, passphrase)?;
        }

        let conn = Connection::open(&db_path).with_context(|| format!("opening {:?}", db_path))?;
        key_connection(&conn, passphrase)?;
        conn.execute_batch(
            "PRAGMA journal_mode=WAL;
             PRAGMA synchronous=NORMAL;
             PRAGMA busy_timeout=5000;",
        )?;
        let mut s = Self { conn };
        s.migrate()?;
        Ok(s)
    }

    fn migrate(&mut self) -> Result<()> {
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS messages (
                 id          TEXT PRIMARY KEY,
                 chat_id     TEXT NOT NULL,
                 sender      TEXT NOT NULL,
                 text        TEXT NOT NULL,
                 status      TEXT NOT NULL DEFAULT 'live',
                 captured_at TEXT NOT NULL,
                 updated_at  TEXT NOT NULL
             );
             CREATE TABLE IF NOT EXISTS edit_history (
                 id          TEXT PRIMARY KEY,
                 message_id  TEXT NOT NULL REFERENCES messages(id),
                 version     INTEGER NOT NULL,
                 text        TEXT NOT NULL,
                 edited_at   TEXT NOT NULL
             );
             CREATE INDEX IF NOT EXISTS idx_messages_status ON messages(status);
             CREATE INDEX IF NOT EXISTS idx_messages_chat ON messages(chat_id);
             CREATE INDEX IF NOT EXISTS idx_edit_history_msg ON edit_history(message_id);",
        )?;
        Ok(())
    }

    pub fn upsert_live(&self, b: &BubbleSnapshot) -> Result<()> {
        let now = Utc::now().to_rfc3339();
        self.conn.execute(
            "INSERT INTO messages (id, chat_id, sender, text, status, captured_at, updated_at)
             VALUES (?1,?2,?3,?4,'live',?5,?5)
             ON CONFLICT(id) DO UPDATE SET updated_at=?5",
            params![b.id, b.chat_id, b.sender, b.text, now],
        )?;
        Ok(())
    }

    pub fn mark_edited(&self, b: &BubbleSnapshot, old_text: &str) -> Result<()> {
        let now = Utc::now().to_rfc3339();
        // Missing row is NOT an error: we may have missed the original `new`
        // event (message sent before the logger attached, or an event WA-JS did
        // not emit — e.g. some "Message yourself" cases). Record it anyway so an
        // edit is never silently dropped.
        let prev_status: Option<String> = self
            .conn
            .query_row(
                "SELECT status FROM messages WHERE id=?1",
                params![b.id],
                |r| r.get(0),
            )
            .optional()?;

        match prev_status {
            Some(status) => {
                let new_status = if status == "deleted" {
                    MessageStatus::EditedThenDeleted
                } else {
                    MessageStatus::Edited
                };
                self.conn.execute(
                    "UPDATE messages SET text=?1, status=?2, updated_at=?3 WHERE id=?4",
                    params![b.text, new_status.as_str(), now, b.id],
                )?;
            }
            None => {
                self.conn.execute(
                    "INSERT INTO messages (id, chat_id, sender, text, status, captured_at, updated_at)
                     VALUES (?1,?2,?3,?4,?5,?6,?6)",
                    params![
                        b.id,
                        b.chat_id,
                        b.sender,
                        b.text,
                        MessageStatus::Edited.as_str(),
                        now
                    ],
                )?;
            }
        }

        let version: i64 = self
            .conn
            .query_row(
                "SELECT COALESCE(MAX(version),0)+1 FROM edit_history WHERE message_id=?1",
                params![b.id],
                |r| r.get(0),
            )
            .unwrap_or(1);

        let edit_id = format!("eh_{}_{}", b.id, version);
        self.conn.execute(
            "INSERT INTO edit_history (id, message_id, version, text, edited_at) VALUES (?1,?2,?3,?4,?5)",
            params![edit_id, b.id, version, old_text, now],
        )?;
        Ok(())
    }

    pub fn mark_deleted(&self, id: &str) -> Result<()> {
        let now = Utc::now().to_rfc3339();
        // Same resilience as mark_edited: a delete for a message we never
        // captured still gets recorded (with an empty body) so the "deleted"
        // badge can surface, rather than erroring the whole event out.
        let prev_status: Option<String> = self
            .conn
            .query_row(
                "SELECT status FROM messages WHERE id=?1",
                params![id],
                |r| r.get(0),
            )
            .optional()?;

        match prev_status {
            Some(status) => {
                let new_status = if status == "edited" {
                    MessageStatus::EditedThenDeleted
                } else {
                    MessageStatus::Deleted
                };
                self.conn.execute(
                    "UPDATE messages SET status=?1, updated_at=?2 WHERE id=?3",
                    params![new_status.as_str(), now, id],
                )?;
            }
            None => {
                self.conn.execute(
                    "INSERT INTO messages (id, chat_id, sender, text, status, captured_at, updated_at)
                     VALUES (?1,'','','',?2,?3,?3)",
                    params![id, MessageStatus::Deleted.as_str(), now],
                )?;
            }
        }
        Ok(())
    }

    pub fn prune(&self) -> Result<(usize, usize)> {
        let n_live = self.conn.execute(
            "DELETE FROM messages WHERE status='live' AND captured_at < datetime('now','-49 hours')",
            [],
        )?;
        let n_edited = self.conn.execute(
            "DELETE FROM edit_history WHERE message_id IN (
                 SELECT id FROM messages WHERE status='live' AND captured_at < datetime('now','-20 minutes')
             )",
            [],
        )?;
        Ok((n_live, n_edited))
    }

    pub fn _message_exists(&self, id: &str) -> Result<bool> {
        let count: i64 = self.conn.query_row(
            "SELECT COUNT(*) FROM messages WHERE id=?1",
            params![id],
            |r| r.get(0),
        )?;
        Ok(count > 0)
    }

    pub fn _get_text(&self, id: &str) -> Result<Option<String>> {
        let r = self.conn.query_row(
            "SELECT text FROM messages WHERE id=?1",
            params![id],
            |row| row.get(0),
        );
        match r {
            Ok(t) => Ok(Some(t)),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(e) => Err(e.into()),
        }
    }

    pub fn get_message_history(&self, id: &str) -> Result<Option<crate::models::MessageHistory>> {
        // The DOM exposes a bubble's bare message id (the MID, e.g. "3EB0..."), while we
        // store the full WA-JS `_serialized` key: `<fromMe>_<chat>_<MID>` for DMs and
        // `<fromMe>_<chat>_<MID>_<author>` for groups. So we match the MID as an
        // underscore-bounded segment ("…_<MID>…"), which covers DMs (suffix), groups
        // (mid-string, before the author), and a full id passed verbatim (exact match).
        // `\` is the LIKE escape so a `_`/`%` inside the id is treated literally.
        let actual_id: String = match self.conn.query_row(
            "SELECT id FROM messages \
             WHERE id = ?1 OR id LIKE '%\\_' || ?1 || '%' ESCAPE '\\' \
             ORDER BY updated_at DESC LIMIT 1",
            params![id],
            |row| row.get(0),
        ) {
            Ok(val) => val,
            Err(rusqlite::Error::QueryReturnedNoRows) => return Ok(None),
            Err(e) => return Err(e.into()),
        };

        let r = self.conn.query_row(
            "SELECT status, text FROM messages WHERE id=?1",
            params![actual_id],
            |row| {
                let status: String = row.get(0)?;
                let text: String = row.get(1)?;
                Ok((status, text))
            },
        );

        let (status, current_text) = match r {
            Ok(val) => val,
            Err(rusqlite::Error::QueryReturnedNoRows) => return Ok(None),
            Err(e) => return Err(e.into()),
        };

        let mut stmt = self.conn.prepare(
            "SELECT version, text, edited_at FROM edit_history WHERE message_id=?1 ORDER BY version ASC",
        )?;

        let edits = stmt
            .query_map(params![actual_id], |row| {
                Ok(crate::models::EditHistoryItem {
                    version: row.get(0)?,
                    text: row.get(1)?,
                    edited_at: row.get(2)?,
                })
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;

        Ok(Some(crate::models::MessageHistory {
            status,
            current_text,
            edits,
        }))
    }

    /// Aggregate snapshot for the injected settings panel (Surface 2): total
    /// captured rows, edited/deleted counts, and the most recently changed
    /// messages (anything not still `live`) with their edit ledgers attached.
    pub fn get_overview(&self, limit: usize) -> Result<crate::models::Overview> {
        let captured: i64 =
            self.conn
                .query_row("SELECT COUNT(*) FROM messages", [], |r| r.get(0))?;
        let edited: i64 = self.conn.query_row(
            "SELECT COUNT(*) FROM messages WHERE status IN ('edited','edited_then_deleted')",
            [],
            |r| r.get(0),
        )?;
        let deleted: i64 = self.conn.query_row(
            "SELECT COUNT(*) FROM messages WHERE status IN ('deleted','edited_then_deleted')",
            [],
            |r| r.get(0),
        )?;

        let mut stmt = self.conn.prepare(
            "SELECT id, chat_id, status, text, updated_at FROM messages \
             WHERE status != 'live' ORDER BY updated_at DESC LIMIT ?1",
        )?;
        let rows = stmt
            .query_map(params![limit as i64], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                ))
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;

        let mut recent = Vec::with_capacity(rows.len());
        for (id, chat_id, status, current_text, updated_at) in rows {
            let mut hstmt = self.conn.prepare(
                "SELECT version, text, edited_at FROM edit_history WHERE message_id=?1 ORDER BY version ASC",
            )?;
            let edits = hstmt
                .query_map(params![id], |row| {
                    Ok(crate::models::EditHistoryItem {
                        version: row.get(0)?,
                        text: row.get(1)?,
                        edited_at: row.get(2)?,
                    })
                })?
                .collect::<std::result::Result<Vec<_>, _>>()?;
            recent.push(crate::models::RecentMessage {
                id,
                chat_id,
                status,
                current_text,
                updated_at,
                edits,
            });
        }

        Ok(crate::models::Overview {
            captured,
            edited,
            deleted,
            recent,
        })
    }

    /// Export the whole vault (every captured message + its edit ledger),
    /// newest first. Backs the settings panel's Export action.
    pub fn export_all(&self) -> Result<Vec<crate::models::RecentMessage>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, chat_id, status, text, updated_at FROM messages ORDER BY updated_at DESC",
        )?;
        let rows = stmt
            .query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                ))
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;

        let mut out = Vec::with_capacity(rows.len());
        for (id, chat_id, status, current_text, updated_at) in rows {
            let mut hstmt = self.conn.prepare(
                "SELECT version, text, edited_at FROM edit_history WHERE message_id=?1 ORDER BY version ASC",
            )?;
            let edits = hstmt
                .query_map(params![id], |row| {
                    Ok(crate::models::EditHistoryItem {
                        version: row.get(0)?,
                        text: row.get(1)?,
                        edited_at: row.get(2)?,
                    })
                })?
                .collect::<std::result::Result<Vec<_>, _>>()?;
            out.push(crate::models::RecentMessage {
                id,
                chat_id,
                status,
                current_text,
                updated_at,
                edits,
            });
        }
        Ok(out)
    }

    /// Permanently clear every captured message and edit from the local vault.
    /// Returns the number of message rows removed. WhatsApp is untouched.
    pub fn clear_all(&self) -> Result<usize> {
        self.conn.execute("DELETE FROM edit_history", [])?;
        let removed = self.conn.execute("DELETE FROM messages", [])?;
        Ok(removed)
    }
}

fn key_connection(conn: &Connection, passphrase: &str) -> Result<()> {
    conn.pragma_update(None, "key", passphrase)
        .context("setting SQLCipher database key")?;
    conn.execute_batch("SELECT count(*) FROM sqlite_master;")
        .context("validating SQLCipher database key")?;
    Ok(())
}

fn is_plaintext_sqlite(path: &Path) -> Result<bool> {
    let header = std::fs::read(path)
        .with_context(|| format!("reading database header from {}", path.display()))?;
    Ok(header.starts_with(b"SQLite format 3\0"))
}

fn migrate_plaintext_to_encrypted(db_path: &Path, passphrase: &str) -> Result<()> {
    let parent = db_path.parent().context("database path has no parent")?;
    let encrypted_tmp = parent.join("messages.db.encrypted-tmp");
    let backup_path = parent.join("messages.db.plaintext-backup");

    if encrypted_tmp.exists() {
        std::fs::remove_file(&encrypted_tmp)
            .with_context(|| format!("removing stale {}", encrypted_tmp.display()))?;
    }

    let plain = Connection::open(db_path)
        .with_context(|| format!("opening plaintext database {}", db_path.display()))?;
    plain.execute_batch("PRAGMA busy_timeout=5000;")?;
    let encrypted_tmp_path = encrypted_tmp.to_string_lossy().into_owned();
    plain
        .execute(
            "ATTACH DATABASE ?1 AS encrypted KEY ?2",
            params![encrypted_tmp_path, passphrase],
        )
        .context("attaching encrypted SQLCipher migration target")?;
    plain
        .execute_batch(
            "SELECT sqlcipher_export('encrypted');
             DETACH DATABASE encrypted;",
        )
        .context("exporting plaintext SQLite database to encrypted SQLCipher database")?;
    drop(plain);

    if backup_path.exists() {
        std::fs::remove_file(&backup_path)
            .with_context(|| format!("removing old {}", backup_path.display()))?;
    }

    std::fs::rename(db_path, &backup_path)
        .with_context(|| format!("backing up plaintext database to {}", backup_path.display()))?;
    std::fs::rename(&encrypted_tmp, db_path)
        .with_context(|| format!("installing encrypted database {}", db_path.display()))?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::Store;
    use crate::models::BubbleSnapshot;
    use rusqlite::{params, Connection};

    const PASSPHRASE: &str = "test-passphrase";

    fn sample_snapshot(id: &str, text: &str) -> BubbleSnapshot {
        BubbleSnapshot {
            id: id.to_string(),
            chat_id: "chat".to_string(),
            sender: "sender".to_string(),
            text: text.to_string(),
            timestamp_text: "now".to_string(),
        }
    }

    #[test]
    fn encrypted_store_reopens_with_passphrase() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open_encrypted(dir.path(), PASSPHRASE).unwrap();
        store
            .upsert_live(&sample_snapshot("msg-1", "hello"))
            .unwrap();
        drop(store);

        let reopened = Store::open_encrypted(dir.path(), PASSPHRASE).unwrap();
        let history = reopened.get_message_history("msg-1").unwrap().unwrap();
        assert_eq!(history.current_text, "hello");
    }

    #[test]
    fn encrypted_store_rejects_wrong_passphrase() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open_encrypted(dir.path(), PASSPHRASE).unwrap();
        store
            .upsert_live(&sample_snapshot("msg-1", "hello"))
            .unwrap();
        drop(store);

        assert!(Store::open_encrypted(dir.path(), "wrong-passphrase").is_err());
    }

    #[test]
    fn encrypted_store_migrates_existing_plaintext_database() {
        let dir = tempfile::tempdir().unwrap();
        let db_path = dir.path().join("messages.db");
        let plain = Connection::open(&db_path).unwrap();
        plain
            .execute_batch(
                "CREATE TABLE messages (
                 id          TEXT PRIMARY KEY,
                 chat_id     TEXT NOT NULL,
                 sender      TEXT NOT NULL,
                 text        TEXT NOT NULL,
                 status      TEXT NOT NULL DEFAULT 'live',
                 captured_at TEXT NOT NULL,
                 updated_at  TEXT NOT NULL
             );",
            )
            .unwrap();
        plain
            .execute(
                "INSERT INTO messages (id, chat_id, sender, text, status, captured_at, updated_at)
                 VALUES (?1, 'chat', 'sender', ?2, 'live', 'now', 'now')",
                params!["msg-1", "plaintext"],
            )
            .unwrap();
        drop(plain);

        let encrypted = Store::open_encrypted(dir.path(), PASSPHRASE).unwrap();
        let history = encrypted.get_message_history("msg-1").unwrap().unwrap();
        assert_eq!(history.current_text, "plaintext");
        drop(encrypted);

        assert!(Connection::open(&db_path)
            .and_then(
                |conn| conn.query_row("SELECT COUNT(*) FROM messages", [], |row| row
                    .get::<_, i64>(0))
            )
            .is_err());
        assert!(dir.path().join("messages.db.plaintext-backup").exists());
    }
}
