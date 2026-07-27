PRAGMA foreign_keys = ON;

ALTER TABLE work_nodes ADD COLUMN width REAL NOT NULL DEFAULT 168
  CHECK (width BETWEEN 140 AND 520);
ALTER TABLE work_nodes ADD COLUMN height REAL NOT NULL DEFAULT 76
  CHECK (height BETWEEN 64 AND 360);

ALTER TABLE projects ADD COLUMN custom_color TEXT NOT NULL DEFAULT '#3778d4'
  CHECK (length(custom_color) = 7 AND substr(custom_color, 1, 1) = '#');
ALTER TABLE projects ADD COLUMN project_type TEXT NOT NULL DEFAULT 'long_term'
  CHECK (project_type IN ('long_term', 'recurring'));
ALTER TABLE projects ADD COLUMN recurrence_kind TEXT
  CHECK (recurrence_kind IS NULL OR recurrence_kind IN ('weekly', 'monthly', 'interval'));
ALTER TABLE projects ADD COLUMN recurrence_value INTEGER
  CHECK (recurrence_value IS NULL OR recurrence_value > 0);
ALTER TABLE projects ADD COLUMN recurrence_start_date TEXT;

ALTER TABLE project_schedules ADD COLUMN is_recurring INTEGER NOT NULL DEFAULT 0
  CHECK (is_recurring IN (0, 1));

CREATE INDEX idx_projects_type ON projects(project_type, archived_at);

CREATE TRIGGER projects_refresh_recurring_schedules
AFTER UPDATE OF project_type, recurrence_kind, recurrence_value, recurrence_start_date ON projects
BEGIN
  DELETE FROM project_schedules
  WHERE project_id = NEW.id
    AND is_recurring = 1
    AND status = 'planned'
    AND scheduled_date >= date('now', 'localtime');
END;

CREATE TRIGGER project_schedules_carry_actual_forward
AFTER UPDATE OF actual_progress, status ON project_schedules
WHEN NEW.status = 'submitted' AND NEW.actual_progress IS NOT NULL
BEGIN
  UPDATE project_schedules
  SET start_progress = NEW.actual_progress,
      target_progress = MAX(target_progress, NEW.actual_progress),
      updated_at = NEW.updated_at
  WHERE id = (
    SELECT next_schedule.id
    FROM project_schedules next_schedule
    WHERE next_schedule.project_id = NEW.project_id
      AND next_schedule.scheduled_date > NEW.scheduled_date
      AND next_schedule.status = 'planned'
    ORDER BY next_schedule.scheduled_date ASC
    LIMIT 1
  );
END;

DROP TRIGGER work_tree_restore_request_apply;
CREATE TRIGGER work_tree_restore_request_apply
AFTER INSERT ON work_tree_restore_requests
BEGIN
  DELETE FROM work_nodes WHERE tree_id = NEW.tree_id;

  INSERT INTO work_nodes
    (id, tree_id, title, description, status, weight, include_in_progress,
     is_optional, node_type, position_x, position_y, width, height, deadline,
     metadata, created_at, updated_at)
  SELECT
    json_extract(value, '$.id'),
    NEW.tree_id,
    json_extract(value, '$.title'),
    COALESCE(json_extract(value, '$.description'), ''),
    json_extract(value, '$.status'),
    COALESCE(json_extract(value, '$.weight'), 1),
    COALESCE(json_extract(value, '$.includeInProgress'), 1),
    COALESCE(json_extract(value, '$.isOptional'), 0),
    COALESCE(json_extract(value, '$.nodeType'), 'task'),
    json_extract(value, '$.positionX'),
    json_extract(value, '$.positionY'),
    COALESCE(json_extract(value, '$.width'), 168),
    COALESCE(json_extract(value, '$.height'), 76),
    json_extract(value, '$.deadline'),
    COALESCE(json_extract(value, '$.metadata'), '{}'),
    json_extract(value, '$.createdAt'),
    json_extract(value, '$.updatedAt')
  FROM json_each(NEW.nodes_json);

  INSERT INTO work_edges
    (id, tree_id, source_node_id, target_node_id, relation_type, is_required,
     label, metadata, created_at, updated_at)
  SELECT
    json_extract(value, '$.id'),
    NEW.tree_id,
    json_extract(value, '$.sourceNodeId'),
    json_extract(value, '$.targetNodeId'),
    json_extract(value, '$.relationType'),
    COALESCE(json_extract(value, '$.isRequired'), 1),
    json_extract(value, '$.label'),
    COALESCE(json_extract(value, '$.metadata'), '{}'),
    json_extract(value, '$.createdAt'),
    json_extract(value, '$.updatedAt')
  FROM json_each(NEW.edges_json);

  UPDATE project_schedules
  SET work_node_id = (
        SELECT json_extract(value, '$.id')
        FROM json_each(NEW.nodes_json)
        WHERE json_extract(value, '$.scheduleEntryId') = project_schedules.id
        LIMIT 1
      ),
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE id IN (
    SELECT json_extract(value, '$.scheduleEntryId')
    FROM json_each(NEW.nodes_json)
    WHERE json_extract(value, '$.scheduleEntryId') IS NOT NULL
  );

  DELETE FROM work_tree_restore_requests WHERE id = NEW.id;
END;

CREATE TABLE recurring_schedule_generation_requests (
  id TEXT PRIMARY KEY NOT NULL,
  occurrences_json TEXT NOT NULL CHECK (json_valid(occurrences_json)),
  created_at TEXT NOT NULL
);

CREATE TRIGGER recurring_schedule_generation_apply
AFTER INSERT ON recurring_schedule_generation_requests
BEGIN
  INSERT OR IGNORE INTO project_schedules
    (id, project_id, scheduled_date, start_progress, target_progress,
     note, status, is_recurring, created_at, updated_at)
  SELECT
    lower(hex(randomblob(16))),
    json_extract(value, '$.projectId'),
    json_extract(value, '$.date'),
    COALESCE((
      SELECT previous.actual_progress
      FROM project_schedules previous
      WHERE previous.project_id = json_extract(value, '$.projectId')
        AND previous.status = 'submitted'
        AND previous.scheduled_date < json_extract(value, '$.date')
      ORDER BY previous.scheduled_date DESC, previous.updated_at DESC
      LIMIT 1
    ), (
      SELECT current_progress FROM projects
      WHERE id = json_extract(value, '$.projectId')
    ), 0),
    COALESCE((
      SELECT previous.actual_progress
      FROM project_schedules previous
      WHERE previous.project_id = json_extract(value, '$.projectId')
        AND previous.status = 'submitted'
        AND previous.scheduled_date < json_extract(value, '$.date')
      ORDER BY previous.scheduled_date DESC, previous.updated_at DESC
      LIMIT 1
    ), (
      SELECT current_progress FROM projects
      WHERE id = json_extract(value, '$.projectId')
    ), 0),
    '周期安排',
    'planned',
    1,
    NEW.created_at,
    NEW.created_at
  FROM json_each(NEW.occurrences_json);

  DELETE FROM recurring_schedule_generation_requests WHERE id = NEW.id;
END;

PRAGMA user_version = 6;
