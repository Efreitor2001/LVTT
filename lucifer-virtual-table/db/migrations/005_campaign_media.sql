ALTER TABLE assets ADD COLUMN kind TEXT NOT NULL DEFAULT 'map'
  CHECK (kind IN ('map', 'portrait', 'model', 'audio'));
ALTER TABLE assets ADD COLUMN name TEXT NOT NULL DEFAULT '';
CREATE INDEX assets_world_kind ON assets(world_id, kind);
