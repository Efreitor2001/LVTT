CREATE TABLE asset_uploads (
  id TEXT PRIMARY KEY,
  world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('map', 'portrait', 'model', 'audio')),
  name TEXT NOT NULL,
  size INTEGER NOT NULL CHECK (size BETWEEN 1 AND 10000000),
  received INTEGER NOT NULL DEFAULT 0 CHECK (received BETWEEN 0 AND size),
  expires_at BIGINT NOT NULL
);
CREATE INDEX asset_uploads_world ON asset_uploads(world_id, expires_at);

CREATE TABLE asset_upload_parts (
  upload_id TEXT NOT NULL REFERENCES asset_uploads(id) ON DELETE CASCADE,
  part_offset INTEGER NOT NULL CHECK (part_offset >= 0),
  data BYTEA NOT NULL CHECK (octet_length(data) BETWEEN 1 AND 524288),
  PRIMARY KEY (upload_id, part_offset)
);

CREATE TABLE token_move_receipts (
  world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  gesture_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  scene_id TEXT NOT NULL,
  token_id TEXT NOT NULL,
  expires_at BIGINT NOT NULL,
  PRIMARY KEY (world_id, gesture_id)
);
CREATE INDEX token_move_receipts_expiry ON token_move_receipts(world_id, expires_at);
