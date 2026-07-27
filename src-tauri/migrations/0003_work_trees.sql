PRAGMA foreign_keys = ON;

ALTER TABLE projects ADD COLUMN progress_mode TEXT NOT NULL DEFAULT 'average'
  CHECK (progress_mode IN ('average', 'weighted'));
ALTER TABLE projects ADD COLUMN progress_source TEXT NOT NULL DEFAULT 'legacy'
  CHECK (progress_source IN ('legacy', 'work_tree'));
ALTER TABLE projects ADD COLUMN legacy_progress INTEGER NOT NULL DEFAULT 0
  CHECK (legacy_progress BETWEEN 0 AND 100);

UPDATE projects SET legacy_progress = current_progress;

CREATE TABLE work_trees (
  id TEXT PRIMARY KEY NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  view_key TEXT NOT NULL DEFAULT 'default',
  root_node_id TEXT,
  viewport_x REAL NOT NULL DEFAULT 0,
  viewport_y REAL NOT NULL DEFAULT 0,
  zoom REAL NOT NULL DEFAULT 1 CHECK (zoom BETWEEN 0.1 AND 4),
  settings TEXT NOT NULL DEFAULT '{}',
  is_favorite INTEGER NOT NULL DEFAULT 0 CHECK (is_favorite IN (0, 1)),
  last_opened_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (project_id, view_key)
);

CREATE TABLE work_nodes (
  id TEXT PRIMARY KEY NOT NULL,
  tree_id TEXT NOT NULL REFERENCES work_trees(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'not_started'
    CHECK (status IN ('not_started', 'in_progress', 'completed', 'blocked', 'skipped')),
  weight INTEGER NOT NULL DEFAULT 1 CHECK (weight > 0),
  include_in_progress INTEGER NOT NULL DEFAULT 1 CHECK (include_in_progress IN (0, 1)),
  is_optional INTEGER NOT NULL DEFAULT 0 CHECK (is_optional IN (0, 1)),
  node_type TEXT NOT NULL DEFAULT 'task',
  position_x REAL NOT NULL,
  position_y REAL NOT NULL,
  deadline TEXT,
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE work_edges (
  id TEXT PRIMARY KEY NOT NULL,
  tree_id TEXT NOT NULL REFERENCES work_trees(id) ON DELETE CASCADE,
  source_node_id TEXT NOT NULL REFERENCES work_nodes(id) ON DELETE CASCADE,
  target_node_id TEXT NOT NULL REFERENCES work_nodes(id) ON DELETE CASCADE,
  relation_type TEXT NOT NULL DEFAULT 'sequence'
    CHECK (relation_type IN ('dependency', 'sequence', 'parallel', 'optional', 'merge', 'reference')),
  is_required INTEGER NOT NULL DEFAULT 1 CHECK (is_required IN (0, 1)),
  label TEXT,
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (source_node_id != target_node_id),
  UNIQUE (tree_id, source_node_id, target_node_id, relation_type)
);

ALTER TABLE project_schedules ADD COLUMN work_node_id TEXT;

CREATE INDEX idx_work_trees_project ON work_trees(project_id);
CREATE INDEX idx_work_trees_recent ON work_trees(last_opened_at DESC);
CREATE INDEX idx_work_nodes_tree ON work_nodes(tree_id);
CREATE INDEX idx_work_nodes_status ON work_nodes(tree_id, status);
CREATE INDEX idx_work_nodes_deadline ON work_nodes(deadline);
CREATE INDEX idx_work_edges_tree ON work_edges(tree_id);
CREATE INDEX idx_work_edges_source ON work_edges(source_node_id);
CREATE INDEX idx_work_edges_target ON work_edges(target_node_id);
CREATE INDEX idx_schedules_work_node ON project_schedules(work_node_id);

INSERT OR IGNORE INTO work_trees
  (id, project_id, view_key, created_at, updated_at)
SELECT 'tree-' || id, id, 'default', updated_at, updated_at
FROM projects;

CREATE TRIGGER work_nodes_insert_progress
AFTER INSERT ON work_nodes
BEGIN
  UPDATE projects
  SET progress_source = 'work_tree',
      current_progress = (
        SELECT CASE
          WHEN COUNT(*) = 0 THEN 0
          WHEN projects.progress_mode = 'weighted' THEN
            CAST(ROUND(
              100.0 * COALESCE(SUM(CASE WHEN n.status = 'completed' THEN n.weight ELSE 0 END), 0)
              / NULLIF(SUM(n.weight), 0)
            ) AS INTEGER)
          ELSE
            CAST(ROUND(
              100.0 * SUM(CASE WHEN n.status = 'completed' THEN 1 ELSE 0 END) / COUNT(*)
            ) AS INTEGER)
        END
        FROM work_nodes n
        JOIN work_trees t ON t.id = n.tree_id
        WHERE t.project_id = projects.id
          AND n.include_in_progress = 1
          AND n.status != 'skipped'
      ),
      updated_at = NEW.updated_at
  WHERE id = (SELECT project_id FROM work_trees WHERE id = NEW.tree_id);
END;

CREATE TRIGGER work_nodes_update_progress
AFTER UPDATE OF status, weight, include_in_progress ON work_nodes
BEGIN
  UPDATE projects
  SET current_progress = (
        SELECT CASE
          WHEN COUNT(*) = 0 THEN 0
          WHEN projects.progress_mode = 'weighted' THEN
            CAST(ROUND(
              100.0 * COALESCE(SUM(CASE WHEN n.status = 'completed' THEN n.weight ELSE 0 END), 0)
              / NULLIF(SUM(n.weight), 0)
            ) AS INTEGER)
          ELSE
            CAST(ROUND(
              100.0 * SUM(CASE WHEN n.status = 'completed' THEN 1 ELSE 0 END) / COUNT(*)
            ) AS INTEGER)
        END
        FROM work_nodes n
        JOIN work_trees t ON t.id = n.tree_id
        WHERE t.project_id = projects.id
          AND n.include_in_progress = 1
          AND n.status != 'skipped'
      ),
      updated_at = NEW.updated_at
  WHERE id = (SELECT project_id FROM work_trees WHERE id = NEW.tree_id);
END;

CREATE TRIGGER work_nodes_delete_progress
AFTER DELETE ON work_nodes
BEGIN
  UPDATE projects
  SET current_progress = (
        SELECT CASE
          WHEN COUNT(*) = 0 THEN 0
          WHEN projects.progress_mode = 'weighted' THEN
            CAST(ROUND(
              100.0 * COALESCE(SUM(CASE WHEN n.status = 'completed' THEN n.weight ELSE 0 END), 0)
              / NULLIF(SUM(n.weight), 0)
            ) AS INTEGER)
          ELSE
            CAST(ROUND(
              100.0 * SUM(CASE WHEN n.status = 'completed' THEN 1 ELSE 0 END) / COUNT(*)
            ) AS INTEGER)
        END
        FROM work_nodes n
        JOIN work_trees t ON t.id = n.tree_id
        WHERE t.project_id = projects.id
          AND n.include_in_progress = 1
          AND n.status != 'skipped'
      ),
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE id = (SELECT project_id FROM work_trees WHERE id = OLD.tree_id);
END;

CREATE TRIGGER work_edges_validate_insert
BEFORE INSERT ON work_edges
BEGIN
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1 FROM work_nodes s JOIN work_nodes t
        ON s.id = NEW.source_node_id AND t.id = NEW.target_node_id
      WHERE s.tree_id = NEW.tree_id AND t.tree_id = NEW.tree_id
    )
    THEN RAISE(ABORT, 'edge nodes must belong to tree')
  END;
END;

CREATE TRIGGER schedules_validate_work_node_insert
BEFORE INSERT ON project_schedules
WHEN NEW.work_node_id IS NOT NULL
BEGIN
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1 FROM work_nodes n JOIN work_trees t ON t.id = n.tree_id
      WHERE n.id = NEW.work_node_id AND t.project_id = NEW.project_id
    )
    THEN RAISE(ABORT, 'schedule node must belong to project')
  END;
END;

CREATE TRIGGER schedules_validate_work_node_update
BEFORE UPDATE OF work_node_id ON project_schedules
WHEN NEW.work_node_id IS NOT NULL
BEGIN
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1 FROM work_nodes n JOIN work_trees t ON t.id = n.tree_id
      WHERE n.id = NEW.work_node_id AND t.project_id = NEW.project_id
    )
    THEN RAISE(ABORT, 'schedule node must belong to project')
  END;
END;

DROP TRIGGER project_schedules_insert_progress;
DROP TRIGGER project_schedules_update_progress;
DROP TRIGGER project_schedules_delete_progress;

CREATE TRIGGER project_schedules_insert_progress
AFTER INSERT ON project_schedules
BEGIN
  INSERT OR IGNORE INTO project_progress_history
    (id, project_id, schedule_id, progress, recorded_at)
  SELECT lower(hex(randomblob(16))), NEW.project_id, NEW.id,
         NEW.actual_progress, NEW.actual_submitted_at
  WHERE NEW.status = 'submitted';

  UPDATE projects
  SET current_progress = CASE WHEN progress_source = 'work_tree'
        THEN current_progress
        ELSE COALESCE((
          SELECT actual_progress FROM project_schedules
          WHERE project_id = NEW.project_id AND status = 'submitted'
          ORDER BY actual_submitted_at DESC, updated_at DESC, id DESC LIMIT 1
        ), 0)
      END,
      legacy_progress = CASE WHEN progress_source = 'legacy' AND NEW.status = 'submitted'
        THEN NEW.actual_progress ELSE legacy_progress END,
      updated_at = CASE WHEN NEW.status = 'submitted' THEN NEW.actual_submitted_at ELSE updated_at END
  WHERE id = NEW.project_id;
END;

CREATE TRIGGER project_schedules_update_progress
AFTER UPDATE OF actual_progress, actual_submitted_at, status ON project_schedules
BEGIN
  INSERT OR IGNORE INTO project_progress_history
    (id, project_id, schedule_id, progress, recorded_at)
  SELECT lower(hex(randomblob(16))), NEW.project_id, NEW.id,
         NEW.actual_progress, NEW.actual_submitted_at
  WHERE NEW.status = 'submitted';

  UPDATE projects
  SET current_progress = CASE WHEN progress_source = 'work_tree'
        THEN current_progress
        ELSE COALESCE((
          SELECT actual_progress FROM project_schedules
          WHERE project_id = NEW.project_id AND status = 'submitted'
          ORDER BY actual_submitted_at DESC, updated_at DESC, id DESC LIMIT 1
        ), 0)
      END,
      legacy_progress = CASE WHEN progress_source = 'legacy'
        THEN COALESCE((
          SELECT actual_progress FROM project_schedules
          WHERE project_id = NEW.project_id AND status = 'submitted'
          ORDER BY actual_submitted_at DESC, updated_at DESC, id DESC LIMIT 1
        ), 0) ELSE legacy_progress END,
      updated_at = NEW.updated_at
  WHERE id = NEW.project_id;
END;

CREATE TRIGGER project_schedules_delete_progress
AFTER DELETE ON project_schedules
BEGIN
  UPDATE projects
  SET current_progress = CASE WHEN progress_source = 'work_tree'
        THEN current_progress
        ELSE COALESCE((
          SELECT actual_progress FROM project_schedules
          WHERE project_id = OLD.project_id AND status = 'submitted'
          ORDER BY actual_submitted_at DESC, updated_at DESC, id DESC LIMIT 1
        ), 0)
      END,
      legacy_progress = CASE WHEN progress_source = 'legacy'
        THEN COALESCE((
          SELECT actual_progress FROM project_schedules
          WHERE project_id = OLD.project_id AND status = 'submitted'
          ORDER BY actual_submitted_at DESC, updated_at DESC, id DESC LIMIT 1
        ), 0) ELSE legacy_progress END,
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE id = OLD.project_id;
END;

PRAGMA user_version = 3;
