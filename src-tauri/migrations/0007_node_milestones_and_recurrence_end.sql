PRAGMA foreign_keys = ON;

ALTER TABLE projects ADD COLUMN recurrence_end_date TEXT;
ALTER TABLE projects ADD COLUMN recurrence_count INTEGER
  CHECK (recurrence_count IS NULL OR recurrence_count > 0);

ALTER TABLE project_schedules ADD COLUMN start_node_ids TEXT NOT NULL DEFAULT '[]'
  CHECK (json_valid(start_node_ids) AND json_type(start_node_ids) = 'array');
ALTER TABLE project_schedules ADD COLUMN target_node_ids TEXT NOT NULL DEFAULT '[]'
  CHECK (json_valid(target_node_ids) AND json_type(target_node_ids) = 'array');
ALTER TABLE project_schedules ADD COLUMN actual_node_ids TEXT NOT NULL DEFAULT '[]'
  CHECK (json_valid(actual_node_ids) AND json_type(actual_node_ids) = 'array');

UPDATE project_schedules
SET target_node_ids = json_array(work_node_id)
WHERE work_node_id IS NOT NULL;

CREATE TRIGGER schedules_validate_node_sets_insert
BEFORE INSERT ON project_schedules
BEGIN
  SELECT CASE WHEN EXISTS (
    SELECT value FROM json_each(NEW.start_node_ids)
    WHERE value NOT IN (
      SELECT n.id FROM work_nodes n
      JOIN work_trees t ON t.id = n.tree_id
      WHERE t.project_id = NEW.project_id
    )
  ) THEN RAISE(ABORT, 'start nodes must belong to project') END;
  SELECT CASE WHEN EXISTS (
    SELECT value FROM json_each(NEW.target_node_ids)
    WHERE value NOT IN (
      SELECT n.id FROM work_nodes n
      JOIN work_trees t ON t.id = n.tree_id
      WHERE t.project_id = NEW.project_id
    )
  ) THEN RAISE(ABORT, 'target nodes must belong to project') END;
END;

CREATE TRIGGER schedules_validate_node_sets_update
BEFORE UPDATE OF start_node_ids, target_node_ids, actual_node_ids ON project_schedules
BEGIN
  SELECT CASE WHEN EXISTS (
    SELECT value FROM json_each(NEW.start_node_ids)
    WHERE value NOT IN (
      SELECT n.id FROM work_nodes n
      JOIN work_trees t ON t.id = n.tree_id
      WHERE t.project_id = NEW.project_id
    )
  ) THEN RAISE(ABORT, 'start nodes must belong to project') END;
  SELECT CASE WHEN EXISTS (
    SELECT value FROM json_each(NEW.target_node_ids)
    WHERE value NOT IN (
      SELECT n.id FROM work_nodes n
      JOIN work_trees t ON t.id = n.tree_id
      WHERE t.project_id = NEW.project_id
    )
  ) THEN RAISE(ABORT, 'target nodes must belong to project') END;
  SELECT CASE WHEN EXISTS (
    SELECT value FROM json_each(NEW.actual_node_ids)
    WHERE value NOT IN (
      SELECT n.id FROM work_nodes n
      JOIN work_trees t ON t.id = n.tree_id
      WHERE t.project_id = NEW.project_id
    )
  ) THEN RAISE(ABORT, 'actual nodes must belong to project') END;
END;

CREATE TRIGGER schedule_node_milestones_carry_forward
AFTER UPDATE OF actual_node_ids, status ON project_schedules
WHEN NEW.status = 'submitted'
BEGIN
  UPDATE project_schedules
  SET start_node_ids = COALESCE((
        SELECT json_group_array(id)
        FROM (
          SELECT DISTINCT value AS id FROM json_each(NEW.start_node_ids)
          UNION
          SELECT DISTINCT value AS id FROM json_each(NEW.actual_node_ids)
        )
      ), '[]'),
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

CREATE TABLE schedule_node_submission_requests (
  id TEXT PRIMARY KEY NOT NULL,
  schedule_id TEXT NOT NULL REFERENCES project_schedules(id) ON DELETE CASCADE,
  actual_node_ids TEXT NOT NULL CHECK (
    json_valid(actual_node_ids) AND json_type(actual_node_ids) = 'array'
  ),
  actual_progress INTEGER NOT NULL CHECK (actual_progress BETWEEN 0 AND 100),
  submitted_at TEXT NOT NULL
);

CREATE TRIGGER schedule_node_submission_apply
AFTER INSERT ON schedule_node_submission_requests
BEGIN
  UPDATE project_schedules
  SET actual_node_ids = NEW.actual_node_ids,
      actual_progress = NEW.actual_progress,
      actual_submitted_at = NEW.submitted_at,
      status = 'submitted',
      updated_at = NEW.submitted_at
  WHERE id = NEW.schedule_id
    AND status != 'cancelled'
    AND scheduled_date <= date('now', 'localtime');

  SELECT CASE WHEN changes() != 1
    THEN RAISE(ABORT, 'schedule cannot be submitted') END;

  UPDATE work_nodes
  SET status = 'completed',
      updated_at = NEW.submitted_at
  WHERE id IN (SELECT value FROM json_each(NEW.actual_node_ids))
    AND tree_id = (
      SELECT t.id
      FROM project_schedules s
      JOIN work_trees t ON t.project_id = s.project_id
      WHERE s.id = NEW.schedule_id AND t.view_key = 'default'
      LIMIT 1
    );

  DELETE FROM schedule_node_submission_requests WHERE id = NEW.id;
END;

PRAGMA user_version = 7;
