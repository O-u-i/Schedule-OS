PRAGMA foreign_keys = OFF;

ALTER TABLE projects ADD COLUMN current_progress INTEGER NOT NULL DEFAULT 0
  CHECK (current_progress BETWEEN 0 AND 100);
ALTER TABLE projects ADD COLUMN status TEXT NOT NULL DEFAULT 'active'
  CHECK (status IN ('active', 'paused', 'completed'));
ALTER TABLE projects ADD COLUMN color TEXT NOT NULL DEFAULT 'ocean'
  CHECK (color IN ('ocean', 'violet', 'emerald', 'amber', 'coral', 'slate'));
ALTER TABLE projects ADD COLUMN archived_at TEXT;

ALTER TABLE tasks RENAME TO legacy_tasks;

CREATE TABLE project_schedules (
  id TEXT PRIMARY KEY NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  scheduled_date TEXT NOT NULL CHECK (
    length(scheduled_date) = 10
    AND substr(scheduled_date, 5, 1) = '-'
    AND substr(scheduled_date, 8, 1) = '-'
  ),
  start_progress INTEGER NOT NULL CHECK (start_progress BETWEEN 0 AND 100),
  target_progress INTEGER NOT NULL CHECK (
    target_progress BETWEEN 0 AND 100 AND target_progress >= start_progress
  ),
  actual_progress INTEGER CHECK (actual_progress BETWEEN 0 AND 100),
  actual_submitted_at TEXT,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'planned'
    CHECK (status IN ('planned', 'submitted', 'cancelled')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (project_id, scheduled_date),
  CHECK (
    (status = 'submitted' AND actual_progress IS NOT NULL AND actual_submitted_at IS NOT NULL)
    OR (status IN ('planned', 'cancelled') AND actual_progress IS NULL AND actual_submitted_at IS NULL)
  )
);

CREATE TABLE project_progress_history (
  id TEXT PRIMARY KEY NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  schedule_id TEXT NOT NULL REFERENCES project_schedules(id) ON DELETE CASCADE,
  progress INTEGER NOT NULL CHECK (progress BETWEEN 0 AND 100),
  recorded_at TEXT NOT NULL,
  UNIQUE (schedule_id, recorded_at)
);

CREATE TABLE app_settings (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE window_states (
  label TEXT PRIMARY KEY NOT NULL,
  x INTEGER,
  y INTEGER,
  width INTEGER NOT NULL CHECK (width > 0),
  height INTEGER NOT NULL CHECK (height > 0),
  always_on_top INTEGER NOT NULL DEFAULT 0 CHECK (always_on_top IN (0, 1)),
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_schedules_date ON project_schedules(scheduled_date);
CREATE INDEX idx_schedules_project_date
  ON project_schedules(project_id, scheduled_date);
CREATE INDEX idx_schedules_actual
  ON project_schedules(project_id, actual_submitted_at DESC)
  WHERE status = 'submitted';
CREATE INDEX idx_projects_archived ON projects(archived_at);
CREATE INDEX idx_progress_history_project
  ON project_progress_history(project_id, recorded_at DESC);

CREATE TRIGGER project_schedules_insert_progress
AFTER INSERT ON project_schedules
BEGIN
  INSERT OR IGNORE INTO project_progress_history
    (id, project_id, schedule_id, progress, recorded_at)
  SELECT lower(hex(randomblob(16))), NEW.project_id, NEW.id,
         NEW.actual_progress, NEW.actual_submitted_at
  WHERE NEW.status = 'submitted';

  UPDATE projects
  SET current_progress = COALESCE((
        SELECT actual_progress
        FROM project_schedules
        WHERE project_id = NEW.project_id AND status = 'submitted'
        ORDER BY actual_submitted_at DESC, updated_at DESC, id DESC LIMIT 1
      ), 0),
      updated_at = CASE
        WHEN NEW.status = 'submitted' THEN NEW.actual_submitted_at
        ELSE updated_at
      END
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
  SET current_progress = COALESCE((
        SELECT actual_progress
        FROM project_schedules
        WHERE project_id = NEW.project_id AND status = 'submitted'
        ORDER BY actual_submitted_at DESC, updated_at DESC, id DESC LIMIT 1
      ), 0),
      updated_at = NEW.updated_at
  WHERE id = NEW.project_id;
END;

CREATE TRIGGER project_schedules_delete_progress
AFTER DELETE ON project_schedules
BEGIN
  UPDATE projects
  SET current_progress = COALESCE((
        SELECT actual_progress
        FROM project_schedules
        WHERE project_id = OLD.project_id AND status = 'submitted'
        ORDER BY actual_submitted_at DESC, updated_at DESC, id DESC LIMIT 1
      ), 0),
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE id = OLD.project_id;
END;

INSERT INTO app_settings (key, value, updated_at)
VALUES
  ('animations_enabled', 'true', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('autostart_initialized', 'false', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
ON CONFLICT(key) DO NOTHING;

PRAGMA user_version = 2;
PRAGMA foreign_keys = ON;
