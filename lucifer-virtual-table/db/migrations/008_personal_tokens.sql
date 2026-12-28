ALTER TABLE assets ALTER COLUMN world_id DROP NOT NULL;
ALTER TABLE assets ADD COLUMN account_id TEXT REFERENCES accounts(id) ON DELETE CASCADE;
ALTER TABLE assets ADD COLUMN expires_at BIGINT;
ALTER TABLE assets ADD COLUMN source_asset_id TEXT;
ALTER TABLE assets ADD CONSTRAINT assets_scope CHECK (
  (world_id IS NOT NULL AND account_id IS NULL AND expires_at IS NULL)
  OR (world_id IS NULL AND account_id IS NOT NULL AND kind IN ('portrait','model') AND source_asset_id IS NULL)
);
CREATE INDEX assets_account ON assets(account_id) WHERE account_id IS NOT NULL;
CREATE UNIQUE INDEX assets_campaign_copy ON assets(world_id, source_asset_id) WHERE source_asset_id IS NOT NULL;

ALTER TABLE asset_uploads ALTER COLUMN world_id DROP NOT NULL;
ALTER TABLE asset_uploads ADD CONSTRAINT account_upload_kind CHECK (world_id IS NOT NULL OR kind IN ('portrait','model'));
CREATE INDEX asset_uploads_account ON asset_uploads(user_id, expires_at) WHERE world_id IS NULL;

CREATE TABLE personal_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  portrait_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
  model_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
  model_height DOUBLE PRECISION CHECK (model_height BETWEEN 0.1 AND 20),
  updated_at BIGINT NOT NULL
);
CREATE INDEX personal_tokens_owner ON personal_tokens(user_id, updated_at DESC);
