CREATE TABLE action_receipts (
  world_id text NOT NULL,
  user_id text NOT NULL,
  id uuid NOT NULL,
  command jsonb NOT NULL,
  version integer NOT NULL,
  PRIMARY KEY (world_id, user_id, id),
  FOREIGN KEY (world_id, user_id) REFERENCES members(world_id, user_id) ON DELETE CASCADE
);
