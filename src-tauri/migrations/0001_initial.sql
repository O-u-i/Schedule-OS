PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  description TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  description TEXT NOT NULL DEFAULT '',
  task_date TEXT NOT NULL CHECK (
    length(task_date) = 10
    AND substr(task_date, 5, 1) = '-'
    AND substr(task_date, 8, 1) = '-'
  ),
  start_time TEXT,
  end_time TEXT,
  status TEXT NOT NULL CHECK (status IN ('todo', 'in_progress', 'completed')),
  progress INTEGER NOT NULL CHECK (progress BETWEEN 0 AND 100),
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (
    (start_time IS NULL AND end_time IS NULL)
    OR (
      start_time IS NOT NULL
      AND end_time IS NOT NULL
      AND length(start_time) = 5
      AND length(end_time) = 5
      AND end_time > start_time
    )
  ),
  CHECK (
    (status = 'todo' AND progress = 0)
    OR (status = 'in_progress' AND progress BETWEEN 0 AND 99)
    OR (status = 'completed' AND progress = 100)
  )
);

CREATE INDEX IF NOT EXISTS idx_tasks_date ON tasks(task_date);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id);
CREATE INDEX IF NOT EXISTS idx_tasks_project_date ON tasks(project_id, task_date);

PRAGMA user_version = 1;

