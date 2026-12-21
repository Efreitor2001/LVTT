CREATE TABLE map_revisions (
  world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  scene_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision >= 0),
  snapshot JSONB NOT NULL,
  created_at BIGINT NOT NULL,
  PRIMARY KEY (world_id, scene_id, revision)
);
