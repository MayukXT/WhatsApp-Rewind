import sqlite3, os

p = os.path.join(os.environ['LOCALAPPDATA'], 'WhatsAppRewind', 'messages.db')
con = sqlite3.connect(f'file:{p}?mode=ro', uri=True)
c = con.cursor()

# Exactly the lookup the Rust code now runs (DOM passes a bare MID).
SQL = (
    "SELECT id, status, substr(text,1,40) FROM messages "
    "WHERE id = ? OR id LIKE '%\\_' || ? || '%' ESCAPE '\\' "
    "ORDER BY updated_at DESC LIMIT 1"
)

print("--- bare-MID -> stored row resolution ---")
for mid in ['3EB0A1CB94E6B27CD23DCE', '3EB0E889422DE8F7C13670',
            '3EB04113B121752B8C1C17', '3EB01265364079CAFF188A', 'DEADBEEFNOTREAL']:
    print(mid, '->', c.execute(SQL, (mid, mid)).fetchone())

print("--- group-id simulation (author suffix after MID) ---")
# A group row would be stored as false_<group>@g.us_<MID>_<author>@lid.
# Verify the same pattern still finds it when the DOM sends the bare MID.
groupish = "false_120363000000000000@g.us_3EB0GROUPTESTMIDXYZ_99999@lid"
con2 = sqlite3.connect(':memory:')
g = con2.cursor()
g.execute("CREATE TABLE messages(id TEXT, status TEXT, text TEXT, updated_at TEXT)")
g.execute("INSERT INTO messages VALUES(?,?,?,?)", (groupish, 'edited', 'hello group', '2026'))
print('group lookup by bare MID ->',
      g.execute(SQL, ('3EB0GROUPTESTMIDXYZ', '3EB0GROUPTESTMIDXYZ')).fetchone())

print("--- reply-edit message: current vs history ---")
r = c.execute(SQL, ('3EB0E889422DE8F7C13670', '3EB0E889422DE8F7C13670')).fetchone()
mid_full = r[0]
print('current_text:', c.execute('SELECT text FROM messages WHERE id=?', (mid_full,)).fetchone()[0])
print('edits:', c.execute('SELECT version, text FROM edit_history WHERE message_id=? ORDER BY version', (mid_full,)).fetchall())
