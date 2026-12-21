CREATE TABLE account_heroes (
 id UUID PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 name TEXT NOT NULL,
 creation JSONB NOT NULL,
 created_at BIGINT NOT NULL
);
CREATE INDEX account_heroes_owner ON account_heroes(user_id,created_at);
CREATE TABLE checkpoint_history (
 world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
 id UUID NOT NULL,
 name TEXT NOT NULL,
 created_at BIGINT NOT NULL,
 state JSONB NOT NULL,
 PRIMARY KEY(world_id,id)
);
