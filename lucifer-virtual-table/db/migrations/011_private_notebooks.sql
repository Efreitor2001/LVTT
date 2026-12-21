CREATE TABLE private_notebooks (
 world_id TEXT NOT NULL,
 user_id TEXT NOT NULL,
 revision INTEGER NOT NULL DEFAULT 1,
 body TEXT NOT NULL,
 PRIMARY KEY (world_id,user_id),
 FOREIGN KEY (world_id,user_id) REFERENCES members(world_id,user_id) ON DELETE CASCADE
);
