CREATE TABLE IF NOT EXISTS wins (
  ip_hash    TEXT    NOT NULL,
  member_id  TEXT    NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (ip_hash, member_id)
);
CREATE INDEX IF NOT EXISTS wins_member ON wins (member_id);

-- Última lista de PNDJs leída de Discord (k = 'miembros', v = JSON, t = fecha en ms)
CREATE TABLE IF NOT EXISTS cache (
  k TEXT    PRIMARY KEY,
  v TEXT    NOT NULL,
  t INTEGER NOT NULL
);
