ALTER TABLE assets DROP CONSTRAINT assets_kind_check;
ALTER TABLE assets ADD CONSTRAINT assets_kind_check CHECK (kind IN ('map','portrait','model','audio','handout'));
ALTER TABLE asset_uploads DROP CONSTRAINT asset_uploads_kind_check;
ALTER TABLE asset_uploads ADD CONSTRAINT asset_uploads_kind_check CHECK (kind IN ('map','portrait','model','audio','handout'));

CREATE TABLE campaign_checkpoints (
  world_id TEXT PRIMARY KEY REFERENCES worlds(id) ON DELETE CASCADE,
  id UUID NOT NULL,
  name TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  state JSONB NOT NULL
);
