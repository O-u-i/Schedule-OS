PRAGMA foreign_keys = ON;

ALTER TABLE project_schedules ADD COLUMN actual_node_statuses TEXT NOT NULL DEFAULT '{}'
  CHECK (json_valid(actual_node_statuses) AND json_type(actual_node_statuses) = 'object');

ALTER TABLE schedule_node_submission_requests ADD COLUMN node_statuses TEXT NOT NULL DEFAULT '{}'
  CHECK (json_valid(node_statuses) AND json_type(node_statuses) = 'object');

UPDATE project_schedules AS schedule
SET actual_node_ids = COALESCE((
      SELECT json_group_array(id)
      FROM (
        SELECT DISTINCT value AS id FROM json_each(schedule.start_node_ids)
        UNION
        SELECT DISTINCT value AS id FROM json_each(schedule.actual_node_ids)
      )
    ), '[]')
WHERE schedule.status = 'submitted';

UPDATE project_schedules AS schedule
SET actual_node_statuses = COALESCE((
      SELECT json_group_object(
        node.id,
        CASE
          WHEN node.id IN (SELECT value FROM json_each(schedule.actual_node_ids))
            THEN 'completed'
          ELSE 'not_started'
        END
      )
      FROM work_nodes node
      JOIN work_trees tree ON tree.id = node.tree_id
      WHERE tree.project_id = schedule.project_id AND tree.view_key = 'default'
    ), '{}')
WHERE schedule.status = 'submitted';

DROP TRIGGER schedule_node_milestones_carry_forward;
DROP TRIGGER schedule_node_submission_apply;

CREATE TRIGGER schedule_node_submission_validate
BEFORE INSERT ON schedule_node_submission_requests
BEGIN
  SELECT CASE WHEN EXISTS (
    SELECT key, value FROM json_each(NEW.node_statuses)
    WHERE value NOT IN ('not_started','in_progress','completed','blocked','skipped')
       OR key NOT IN (
         SELECT node.id
         FROM project_schedules schedule
         JOIN work_trees tree ON tree.project_id = schedule.project_id
         JOIN work_nodes node ON node.tree_id = tree.id
         WHERE schedule.id = NEW.schedule_id AND tree.view_key = 'default'
       )
  ) THEN RAISE(ABORT, 'invalid schedule node statuses') END;
END;

CREATE TRIGGER schedule_node_milestones_carry_forward
AFTER UPDATE OF actual_node_ids, status ON project_schedules
WHEN NEW.status = 'submitted'
BEGIN
  UPDATE project_schedules
  SET start_node_ids = COALESCE((
        SELECT previous.actual_node_ids
        FROM project_schedules previous
        WHERE previous.project_id = project_schedules.project_id
          AND previous.scheduled_date < project_schedules.scheduled_date
          AND previous.status = 'submitted'
        ORDER BY previous.scheduled_date DESC, previous.updated_at DESC, previous.id DESC
        LIMIT 1
      ), '[]'),
      updated_at = NEW.updated_at
  WHERE project_id = NEW.project_id
    AND scheduled_date > NEW.scheduled_date
    AND status = 'planned';
END;

CREATE TRIGGER schedule_node_submission_apply
AFTER INSERT ON schedule_node_submission_requests
BEGIN
  UPDATE project_schedules
  SET actual_node_statuses = NEW.node_statuses,
      actual_node_ids = COALESCE((
        SELECT json_group_array(key)
        FROM json_each(NEW.node_statuses)
        WHERE value = 'completed'
      ), '[]'),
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
  SET status = json_extract(
        NEW.node_statuses,
        '$."' || replace(id, '"', '\"') || '"'
      ),
      updated_at = NEW.submitted_at
  WHERE tree_id = (
      SELECT tree.id
      FROM project_schedules schedule
      JOIN work_trees tree ON tree.project_id = schedule.project_id
      WHERE schedule.id = NEW.schedule_id AND tree.view_key = 'default'
      LIMIT 1
    )
    AND json_type(
      NEW.node_statuses,
      '$."' || replace(id, '"', '\"') || '"'
    ) IS NOT NULL;

  UPDATE project_schedules
  SET actual_node_statuses = COALESCE((
        SELECT json_group_object(node.id, node.status)
        FROM work_nodes node
        JOIN work_trees tree ON tree.id = node.tree_id
        WHERE tree.project_id = project_schedules.project_id
          AND tree.view_key = 'default'
      ), '{}'),
      actual_node_ids = COALESCE((
        SELECT json_group_array(node.id)
        FROM work_nodes node
        JOIN work_trees tree ON tree.id = node.tree_id
        WHERE tree.project_id = project_schedules.project_id
          AND tree.view_key = 'default'
          AND node.status = 'completed'
      ), '[]'),
      actual_progress = (
        SELECT project.current_progress FROM projects project
        WHERE project.id = project_schedules.project_id
      ),
      updated_at = NEW.submitted_at
  WHERE id = NEW.schedule_id;

  DELETE FROM schedule_node_submission_requests WHERE id = NEW.id;
END;

CREATE TRIGGER work_nodes_sync_latest_schedule_status
AFTER UPDATE OF status ON work_nodes
BEGIN
  UPDATE project_schedules
  SET actual_node_statuses = COALESCE((
        SELECT json_group_object(node.id, node.status)
        FROM work_nodes node
        WHERE node.tree_id = NEW.tree_id
      ), '{}'),
      actual_node_ids = COALESCE((
        SELECT json_group_array(node.id)
        FROM work_nodes node
        WHERE node.tree_id = NEW.tree_id AND node.status = 'completed'
      ), '[]'),
      actual_progress = (
        SELECT CASE
          WHEN COUNT(*) = 0 THEN 0
          WHEN project.progress_mode = 'weighted' THEN CAST(ROUND(
            100.0 * COALESCE(SUM(CASE WHEN node.status = 'completed' THEN node.weight ELSE 0 END), 0)
            / NULLIF(SUM(node.weight), 0)
          ) AS INTEGER)
          ELSE CAST(ROUND(
            100.0 * SUM(CASE WHEN node.status = 'completed' THEN 1 ELSE 0 END)
            / COUNT(*)
          ) AS INTEGER)
        END
        FROM work_nodes node
        JOIN work_trees tree ON tree.id = node.tree_id
        JOIN projects project ON project.id = tree.project_id
        WHERE node.tree_id = NEW.tree_id
          AND node.include_in_progress = 1
          AND node.status != 'skipped'
      ),
      updated_at = NEW.updated_at
  WHERE id = (
    SELECT schedule.id
    FROM project_schedules schedule
    JOIN work_trees tree ON tree.project_id = schedule.project_id
    WHERE tree.id = NEW.tree_id
      AND schedule.status = 'submitted'
    ORDER BY schedule.scheduled_date DESC, schedule.updated_at DESC, schedule.id DESC
    LIMIT 1
  );
END;

CREATE TABLE project_progress_reset_requests (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL
);

CREATE TRIGGER project_progress_reset_apply
AFTER INSERT ON project_progress_reset_requests
BEGIN
  UPDATE work_nodes
  SET status = 'not_started', updated_at = NEW.created_at
  WHERE tree_id = (
    SELECT id FROM work_trees
    WHERE project_id = NEW.project_id AND view_key = 'default'
    LIMIT 1
  ) AND status != 'not_started';

  UPDATE project_schedules
  SET start_node_ids = '[]',
      start_progress = 0,
      target_progress = CAST(ROUND(
        100.0 * (
          SELECT COUNT(DISTINCT value) FROM json_each(project_schedules.target_node_ids)
        ) / MAX(1, (
          SELECT COUNT(*) FROM work_nodes node
          JOIN work_trees tree ON tree.id = node.tree_id
          WHERE tree.project_id = NEW.project_id
            AND tree.view_key = 'default'
            AND node.status != 'skipped'
        ))
      ) AS INTEGER),
      updated_at = NEW.created_at
  WHERE project_id = NEW.project_id AND status = 'planned';

  DELETE FROM project_progress_reset_requests WHERE id = NEW.id;
END;

PRAGMA user_version = 9;
