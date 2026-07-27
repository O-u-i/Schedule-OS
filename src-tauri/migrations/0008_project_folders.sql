CREATE TABLE project_folders (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  description TEXT NOT NULL DEFAULT '',
  viewport_x REAL NOT NULL DEFAULT 0,
  viewport_y REAL NOT NULL DEFAULT 0,
  zoom REAL NOT NULL DEFAULT 1 CHECK (zoom BETWEEN 0.1 AND 4),
  settings TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(settings)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE project_folder_members (
  folder_id TEXT NOT NULL REFERENCES project_folders(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
  position_x REAL NOT NULL DEFAULT 80,
  position_y REAL NOT NULL DEFAULT 80,
  width REAL NOT NULL DEFAULT 190 CHECK (width BETWEEN 150 AND 520),
  height REAL NOT NULL DEFAULT 90 CHECK (height BETWEEN 64 AND 360),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (folder_id, project_id)
);

CREATE TABLE project_folder_edges (
  id TEXT PRIMARY KEY,
  folder_id TEXT NOT NULL REFERENCES project_folders(id) ON DELETE CASCADE,
  source_project_id TEXT NOT NULL,
  target_project_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (source_project_id <> target_project_id),
  UNIQUE (folder_id, source_project_id, target_project_id),
  FOREIGN KEY (folder_id, source_project_id)
    REFERENCES project_folder_members(folder_id, project_id) ON DELETE CASCADE,
  FOREIGN KEY (folder_id, target_project_id)
    REFERENCES project_folder_members(folder_id, project_id) ON DELETE CASCADE
);

CREATE TABLE project_folder_move_requests (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  folder_id TEXT REFERENCES project_folders(id) ON DELETE CASCADE,
  position_x REAL NOT NULL DEFAULT 80,
  position_y REAL NOT NULL DEFAULT 80,
  created_at TEXT NOT NULL
);

CREATE TABLE project_folder_position_requests (
  id TEXT PRIMARY KEY,
  folder_id TEXT NOT NULL REFERENCES project_folders(id) ON DELETE CASCADE,
  positions_json TEXT NOT NULL CHECK (json_valid(positions_json)),
  created_at TEXT NOT NULL
);

CREATE INDEX idx_project_folder_members_folder
  ON project_folder_members(folder_id);
CREATE INDEX idx_project_folder_edges_folder
  ON project_folder_edges(folder_id);

CREATE TRIGGER project_folder_edges_prevent_cycle
BEFORE INSERT ON project_folder_edges
BEGIN
  SELECT CASE WHEN EXISTS (
    WITH RECURSIVE reachable(project_id) AS (
      SELECT NEW.target_project_id
      UNION
      SELECT edge.target_project_id
      FROM project_folder_edges edge
      JOIN reachable ON edge.source_project_id = reachable.project_id
      WHERE edge.folder_id = NEW.folder_id
    )
    SELECT 1 FROM reachable WHERE project_id = NEW.source_project_id
  ) THEN RAISE(ABORT, 'folder edge would create cycle') END;
END;

CREATE TRIGGER project_folder_move_request_apply
AFTER INSERT ON project_folder_move_requests
BEGIN
  DELETE FROM project_folder_members WHERE project_id = NEW.project_id;
  INSERT INTO project_folder_members (
    folder_id, project_id, position_x, position_y, width, height, created_at, updated_at
  )
  SELECT
    NEW.folder_id, NEW.project_id, NEW.position_x, NEW.position_y, 190, 90,
    NEW.created_at, NEW.created_at
  WHERE NEW.folder_id IS NOT NULL;
  DELETE FROM project_folder_move_requests WHERE id = NEW.id;
END;

CREATE TRIGGER project_folder_position_request_apply
AFTER INSERT ON project_folder_position_requests
BEGIN
  UPDATE project_folder_members
  SET
    position_x = COALESCE((
      SELECT json_extract(value, '$.x')
      FROM json_each(NEW.positions_json)
      WHERE json_extract(value, '$.projectId') = project_folder_members.project_id
    ), position_x),
    position_y = COALESCE((
      SELECT json_extract(value, '$.y')
      FROM json_each(NEW.positions_json)
      WHERE json_extract(value, '$.projectId') = project_folder_members.project_id
    ), position_y),
    updated_at = NEW.created_at
  WHERE folder_id = NEW.folder_id
    AND project_id IN (
      SELECT json_extract(value, '$.projectId') FROM json_each(NEW.positions_json)
    );
  DELETE FROM project_folder_position_requests WHERE id = NEW.id;
END;

PRAGMA user_version = 8;
