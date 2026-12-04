-- Un voto por cada pareja (conexión, PNDJ)
CREATE TABLE IF NOT EXISTS wins (
  ip_hash    TEXT    NOT NULL,
  member_id  TEXT    NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (ip_hash, member_id)
);
CREATE INDEX IF NOT EXISTS wins_member ON wins (member_id);
