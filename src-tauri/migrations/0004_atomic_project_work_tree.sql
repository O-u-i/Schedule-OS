PRAGMA foreign_keys = ON;

CREATE TRIGGER projects_initialize_default_work_tree
AFTER INSERT ON projects
BEGIN
  INSERT OR IGNORE INTO work_trees
    (id, project_id, view_key, created_at, updated_at)
  VALUES (
    lower(hex(randomblob(16))),
    NEW.id,
    'default',
    NEW.created_at,
    NEW.updated_at
  );
END;

INSERT OR IGNORE INTO work_trees
  (id, project_id, view_key, created_at, updated_at)
SELECT 'tree-' || id, id, 'default', updated_at, updated_at
FROM projects;

PRAGMA user_version = 4;
