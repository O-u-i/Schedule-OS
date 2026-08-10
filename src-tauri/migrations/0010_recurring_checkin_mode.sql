PRAGMA foreign_keys = ON;

ALTER TABLE projects ADD COLUMN recurrence_tracking_mode TEXT NOT NULL DEFAULT 'node'
  CHECK (recurrence_tracking_mode IN ('node', 'checkin'));

CREATE TABLE schedule_checkin_items (
  id TEXT PRIMARY KEY NOT NULL,
  schedule_id TEXT NOT NULL REFERENCES project_schedules(id) ON DELETE CASCADE,
  node_id TEXT REFERENCES work_nodes(id) ON DELETE SET NULL,
  node_title TEXT NOT NULL,
  result TEXT CHECK (result IS NULL OR result IN ('completed', 'missed')),
  recorded_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (schedule_id, node_id)
);

CREATE INDEX idx_schedule_checkin_items_schedule
  ON schedule_checkin_items(schedule_id);
CREATE INDEX idx_schedule_checkin_items_node
  ON schedule_checkin_items(node_id);

CREATE TABLE schedule_checkin_submission_requests (
  id TEXT PRIMARY KEY NOT NULL,
  schedule_id TEXT NOT NULL REFERENCES project_schedules(id) ON DELETE CASCADE,
  results_json TEXT NOT NULL
    CHECK (json_valid(results_json) AND json_type(results_json) = 'object'),
  submitted_at TEXT NOT NULL
);

CREATE TRIGGER projects_lock_recurrence_tracking_mode
BEFORE UPDATE OF recurrence_tracking_mode ON projects
WHEN NEW.recurrence_tracking_mode != OLD.recurrence_tracking_mode
BEGIN
  SELECT RAISE(ABORT, 'recurrence tracking mode cannot be changed');
END;

CREATE TRIGGER projects_validate_checkin_mode_insert
BEFORE INSERT ON projects
WHEN NEW.recurrence_tracking_mode = 'checkin' AND NEW.project_type != 'recurring'
BEGIN
  SELECT RAISE(ABORT, 'checkin mode requires a recurring project');
END;

CREATE TRIGGER projects_validate_checkin_mode_update
BEFORE UPDATE OF project_type ON projects
WHEN NEW.recurrence_tracking_mode = 'checkin' AND NEW.project_type != 'recurring'
BEGIN
  SELECT RAISE(ABORT, 'checkin mode requires a recurring project');
END;

CREATE TRIGGER checkin_nodes_validate_insert
BEFORE INSERT ON work_nodes
WHEN (SELECT project.recurrence_tracking_mode
      FROM work_trees tree JOIN projects project ON project.id = tree.project_id
      WHERE tree.id = NEW.tree_id) = 'checkin'
  AND NEW.status NOT IN ('not_started', 'in_progress')
BEGIN
  SELECT RAISE(ABORT, 'checkin nodes only support not_started and in_progress');
END;

CREATE TRIGGER checkin_nodes_validate_update
BEFORE UPDATE OF status ON work_nodes
WHEN (SELECT project.recurrence_tracking_mode
      FROM work_trees tree JOIN projects project ON project.id = tree.project_id
      WHERE tree.id = NEW.tree_id) = 'checkin'
  AND NEW.status NOT IN ('not_started', 'in_progress')
BEGIN
  SELECT RAISE(ABORT, 'checkin nodes only support not_started and in_progress');
END;

DROP TRIGGER work_nodes_insert_progress;
CREATE TRIGGER work_nodes_insert_progress
AFTER INSERT ON work_nodes
WHEN (SELECT project.recurrence_tracking_mode
      FROM work_trees tree JOIN projects project ON project.id = tree.project_id
      WHERE tree.id = NEW.tree_id) = 'node'
BEGIN
  UPDATE projects
  SET progress_source = 'work_tree',
      current_progress = (
        SELECT CASE
          WHEN COUNT(*) = 0 THEN 0
          WHEN projects.progress_mode = 'weighted' THEN CAST(ROUND(
            100.0 * COALESCE(SUM(CASE WHEN node.status = 'completed' THEN node.weight ELSE 0 END), 0)
            / NULLIF(SUM(node.weight), 0)
          ) AS INTEGER)
          ELSE CAST(ROUND(
            100.0 * SUM(CASE WHEN node.status = 'completed' THEN 1 ELSE 0 END) / COUNT(*)
          ) AS INTEGER)
        END
        FROM work_nodes node JOIN work_trees tree ON tree.id = node.tree_id
        WHERE tree.project_id = projects.id
          AND node.include_in_progress = 1 AND node.status != 'skipped'
      ),
      updated_at = NEW.updated_at
  WHERE id = (SELECT project_id FROM work_trees WHERE id = NEW.tree_id);
END;

DROP TRIGGER work_nodes_update_progress;
CREATE TRIGGER work_nodes_update_progress
AFTER UPDATE OF status, weight, include_in_progress ON work_nodes
WHEN (SELECT project.recurrence_tracking_mode
      FROM work_trees tree JOIN projects project ON project.id = tree.project_id
      WHERE tree.id = NEW.tree_id) = 'node'
BEGIN
  UPDATE projects
  SET current_progress = (
        SELECT CASE
          WHEN COUNT(*) = 0 THEN 0
          WHEN projects.progress_mode = 'weighted' THEN CAST(ROUND(
            100.0 * COALESCE(SUM(CASE WHEN node.status = 'completed' THEN node.weight ELSE 0 END), 0)
            / NULLIF(SUM(node.weight), 0)
          ) AS INTEGER)
          ELSE CAST(ROUND(
            100.0 * SUM(CASE WHEN node.status = 'completed' THEN 1 ELSE 0 END) / COUNT(*)
          ) AS INTEGER)
        END
        FROM work_nodes node JOIN work_trees tree ON tree.id = node.tree_id
        WHERE tree.project_id = projects.id
          AND node.include_in_progress = 1 AND node.status != 'skipped'
      ),
      updated_at = NEW.updated_at
  WHERE id = (SELECT project_id FROM work_trees WHERE id = NEW.tree_id);
END;

DROP TRIGGER work_nodes_delete_progress;
CREATE TRIGGER work_nodes_delete_progress
AFTER DELETE ON work_nodes
WHEN (SELECT project.recurrence_tracking_mode
      FROM work_trees tree JOIN projects project ON project.id = tree.project_id
      WHERE tree.id = OLD.tree_id) = 'node'
BEGIN
  UPDATE projects
  SET current_progress = (
        SELECT CASE
          WHEN COUNT(*) = 0 THEN 0
          WHEN projects.progress_mode = 'weighted' THEN CAST(ROUND(
            100.0 * COALESCE(SUM(CASE WHEN node.status = 'completed' THEN node.weight ELSE 0 END), 0)
            / NULLIF(SUM(node.weight), 0)
          ) AS INTEGER)
          ELSE CAST(ROUND(
            100.0 * SUM(CASE WHEN node.status = 'completed' THEN 1 ELSE 0 END) / COUNT(*)
          ) AS INTEGER)
        END
        FROM work_nodes node JOIN work_trees tree ON tree.id = node.tree_id
        WHERE tree.project_id = projects.id
          AND node.include_in_progress = 1 AND node.status != 'skipped'
      ),
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE id = (SELECT project_id FROM work_trees WHERE id = OLD.tree_id);
END;

DROP TRIGGER work_nodes_sync_latest_schedule_status;
CREATE TRIGGER work_nodes_sync_latest_schedule_status
AFTER UPDATE OF status ON work_nodes
WHEN (SELECT project.recurrence_tracking_mode
      FROM work_trees tree JOIN projects project ON project.id = tree.project_id
      WHERE tree.id = NEW.tree_id) = 'node'
BEGIN
  UPDATE project_schedules
  SET actual_node_statuses = COALESCE((
        SELECT json_group_object(node.id, node.status)
        FROM work_nodes node WHERE node.tree_id = NEW.tree_id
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
            100.0 * SUM(CASE WHEN node.status = 'completed' THEN 1 ELSE 0 END) / COUNT(*)
          ) AS INTEGER)
        END
        FROM work_nodes node
        JOIN work_trees tree ON tree.id = node.tree_id
        JOIN projects project ON project.id = tree.project_id
        WHERE node.tree_id = NEW.tree_id
          AND node.include_in_progress = 1 AND node.status != 'skipped'
      ),
      updated_at = NEW.updated_at
  WHERE id = (
    SELECT schedule.id
    FROM project_schedules schedule
    JOIN work_trees tree ON tree.project_id = schedule.project_id
    WHERE tree.id = NEW.tree_id AND schedule.status = 'submitted'
    ORDER BY schedule.scheduled_date DESC, schedule.updated_at DESC, schedule.id DESC
    LIMIT 1
  );
END;

DROP TRIGGER recurring_schedule_generation_apply;

CREATE TRIGGER checkin_schedule_create_items
AFTER INSERT ON project_schedules
WHEN (SELECT recurrence_tracking_mode FROM projects WHERE id = NEW.project_id) = 'checkin'
BEGIN
  INSERT OR IGNORE INTO schedule_checkin_items
    (id, schedule_id, node_id, node_title, result, recorded_at, created_at, updated_at)
  SELECT lower(hex(randomblob(16))), NEW.id, node.id, node.title,
         NULL, NULL, NEW.created_at, NEW.created_at
  FROM work_trees tree JOIN work_nodes node ON node.tree_id = tree.id
  WHERE tree.project_id = NEW.project_id AND tree.view_key = 'default'
    AND date(node.created_at) <= NEW.scheduled_date;

  UPDATE projects
  SET progress_source = 'work_tree',
      current_progress = COALESCE((
        SELECT CAST(ROUND(100.0 * SUM(CASE WHEN item.result = 'completed' THEN 1 ELSE 0 END)
                          / NULLIF(COUNT(*), 0)) AS INTEGER)
        FROM schedule_checkin_items item
        JOIN project_schedules schedule ON schedule.id = item.schedule_id
        WHERE schedule.project_id = NEW.project_id
          AND schedule.status != 'cancelled'
          AND schedule.scheduled_date <= date('now', 'localtime')
      ), 0),
      updated_at = NEW.updated_at
  WHERE id = NEW.project_id;
END;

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
      SELECT previous.actual_progress FROM project_schedules previous
      WHERE previous.project_id = json_extract(value, '$.projectId')
        AND previous.status = 'submitted'
        AND previous.scheduled_date < json_extract(value, '$.date')
      ORDER BY previous.scheduled_date DESC, previous.updated_at DESC LIMIT 1
    ), (SELECT current_progress FROM projects WHERE id = json_extract(value, '$.projectId')), 0),
    COALESCE((
      SELECT previous.actual_progress FROM project_schedules previous
      WHERE previous.project_id = json_extract(value, '$.projectId')
        AND previous.status = 'submitted'
        AND previous.scheduled_date < json_extract(value, '$.date')
      ORDER BY previous.scheduled_date DESC, previous.updated_at DESC LIMIT 1
    ), (SELECT current_progress FROM projects WHERE id = json_extract(value, '$.projectId')), 0),
    CASE WHEN (SELECT recurrence_tracking_mode FROM projects
                    WHERE id = json_extract(value, '$.projectId')) = 'checkin'
      THEN '周期打卡' ELSE '周期安排' END,
    'planned', 1, NEW.created_at, NEW.created_at
  FROM json_each(NEW.occurrences_json);

  INSERT OR IGNORE INTO schedule_checkin_items
    (id, schedule_id, node_id, node_title, result, recorded_at, created_at, updated_at)
  SELECT lower(hex(randomblob(16))), schedule.id, node.id, node.title,
         NULL, NULL, NEW.created_at, NEW.created_at
  FROM json_each(NEW.occurrences_json) occurrence
  JOIN project_schedules schedule
    ON schedule.project_id = json_extract(occurrence.value, '$.projectId')
   AND schedule.scheduled_date = json_extract(occurrence.value, '$.date')
  JOIN projects project ON project.id = schedule.project_id
  JOIN work_trees tree ON tree.project_id = project.id AND tree.view_key = 'default'
  JOIN work_nodes node ON node.tree_id = tree.id
  WHERE project.recurrence_tracking_mode = 'checkin'
    AND date(node.created_at) <= schedule.scheduled_date;

  UPDATE projects
  SET progress_source = 'work_tree',
      current_progress = COALESCE((
        SELECT CAST(ROUND(100.0 * SUM(CASE WHEN item.result = 'completed' THEN 1 ELSE 0 END)
                          / NULLIF(COUNT(*), 0)) AS INTEGER)
        FROM schedule_checkin_items item
        JOIN project_schedules schedule ON schedule.id = item.schedule_id
        WHERE schedule.project_id = projects.id
          AND schedule.status != 'cancelled'
          AND schedule.scheduled_date <= date('now', 'localtime')
      ), 0),
      updated_at = NEW.created_at
  WHERE recurrence_tracking_mode = 'checkin'
    AND id IN (SELECT json_extract(value, '$.projectId') FROM json_each(NEW.occurrences_json));

  DELETE FROM recurring_schedule_generation_requests WHERE id = NEW.id;
END;

CREATE TRIGGER checkin_node_adds_generated_schedule_items
AFTER INSERT ON work_nodes
WHEN (SELECT project.recurrence_tracking_mode
      FROM work_trees tree JOIN projects project ON project.id = tree.project_id
      WHERE tree.id = NEW.tree_id) = 'checkin'
BEGIN
  INSERT OR IGNORE INTO schedule_checkin_items
    (id, schedule_id, node_id, node_title, result, recorded_at, created_at, updated_at)
  SELECT lower(hex(randomblob(16))), schedule.id, NEW.id, NEW.title,
         NULL, NULL, NEW.created_at, NEW.created_at
  FROM project_schedules schedule
  JOIN work_trees tree ON tree.project_id = schedule.project_id
  WHERE tree.id = NEW.tree_id
    AND schedule.status != 'cancelled'
    AND schedule.scheduled_date >= date(NEW.created_at);

  UPDATE projects
  SET current_progress = COALESCE((
        SELECT CAST(ROUND(100.0 * SUM(CASE WHEN item.result = 'completed' THEN 1 ELSE 0 END)
                          / NULLIF(COUNT(*), 0)) AS INTEGER)
        FROM schedule_checkin_items item
        JOIN project_schedules schedule ON schedule.id = item.schedule_id
        WHERE schedule.project_id = projects.id
          AND schedule.status != 'cancelled'
          AND schedule.scheduled_date <= date('now', 'localtime')
      ), 0),
      progress_source = 'work_tree',
      updated_at = NEW.updated_at
  WHERE id = (SELECT project_id FROM work_trees WHERE id = NEW.tree_id);
END;

CREATE TRIGGER checkin_node_title_snapshot_update
AFTER UPDATE OF title ON work_nodes
BEGIN
  UPDATE schedule_checkin_items
  SET node_title = NEW.title, updated_at = NEW.updated_at
  WHERE node_id = NEW.id AND result IS NULL
    AND schedule_id IN (
      SELECT id FROM project_schedules
      WHERE scheduled_date >= date('now', 'localtime')
    );
END;

CREATE TRIGGER checkin_node_remove_future_items
BEFORE DELETE ON work_nodes
BEGIN
  DELETE FROM schedule_checkin_items
  WHERE node_id = OLD.id AND result IS NULL
    AND schedule_id IN (
      SELECT id FROM project_schedules
      WHERE scheduled_date > date('now', 'localtime')
    );
END;

CREATE TRIGGER schedule_checkin_submission_validate
BEFORE INSERT ON schedule_checkin_submission_requests
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM project_schedules schedule
    JOIN projects project ON project.id = schedule.project_id
    WHERE schedule.id = NEW.schedule_id
      AND project.recurrence_tracking_mode = 'checkin'
      AND schedule.status != 'cancelled'
      AND schedule.scheduled_date <= date('now', 'localtime')
  ) THEN RAISE(ABORT, 'checkin schedule cannot be submitted') END;

  SELECT CASE WHEN EXISTS (
    SELECT key, value FROM json_each(NEW.results_json)
    WHERE key NOT IN (
      SELECT id FROM schedule_checkin_items WHERE schedule_id = NEW.schedule_id
    ) OR (value IS NOT NULL AND value NOT IN ('completed', 'missed'))
  ) THEN RAISE(ABORT, 'invalid checkin results') END;

  SELECT CASE WHEN
    (SELECT COUNT(*) FROM json_each(NEW.results_json)) !=
    (SELECT COUNT(*) FROM schedule_checkin_items WHERE schedule_id = NEW.schedule_id)
  THEN RAISE(ABORT, 'checkin results must include every item') END;
END;

CREATE TRIGGER schedule_checkin_submission_apply
AFTER INSERT ON schedule_checkin_submission_requests
BEGIN
  UPDATE schedule_checkin_items
  SET result = json_extract(NEW.results_json, '$."' || replace(id, '"', '\"') || '"'),
      recorded_at = CASE
        WHEN json_type(NEW.results_json, '$."' || replace(id, '"', '\"') || '"') = 'null'
          THEN NULL ELSE NEW.submitted_at END,
      updated_at = NEW.submitted_at
  WHERE schedule_id = NEW.schedule_id;

  UPDATE work_nodes
  SET status = 'in_progress', updated_at = NEW.submitted_at
  WHERE status = 'not_started' AND id IN (
    SELECT item.node_id FROM schedule_checkin_items item
    WHERE item.schedule_id = NEW.schedule_id AND item.result IS NOT NULL
      AND item.node_id IS NOT NULL
  );

  UPDATE project_schedules
  SET status = CASE WHEN EXISTS (
        SELECT 1 FROM schedule_checkin_items item
        WHERE item.schedule_id = NEW.schedule_id AND item.result IS NOT NULL
      ) THEN 'submitted' ELSE 'planned' END,
      actual_progress = CASE WHEN EXISTS (
        SELECT 1 FROM schedule_checkin_items item
        WHERE item.schedule_id = NEW.schedule_id AND item.result IS NOT NULL
      ) THEN COALESCE((
        SELECT CAST(ROUND(100.0 * SUM(CASE WHEN item.result = 'completed' THEN 1 ELSE 0 END)
                          / NULLIF(COUNT(*), 0)) AS INTEGER)
        FROM schedule_checkin_items item WHERE item.schedule_id = NEW.schedule_id
      ), 0) ELSE NULL END,
      actual_submitted_at = CASE WHEN EXISTS (
        SELECT 1 FROM schedule_checkin_items item
        WHERE item.schedule_id = NEW.schedule_id AND item.result IS NOT NULL
      ) THEN NEW.submitted_at ELSE NULL END,
      actual_node_ids = COALESCE((
        SELECT json_group_array(node_id) FROM schedule_checkin_items
        WHERE schedule_id = NEW.schedule_id AND result = 'completed' AND node_id IS NOT NULL
      ), '[]'),
      actual_node_statuses = '{}',
      updated_at = NEW.submitted_at
  WHERE id = NEW.schedule_id;

  UPDATE projects
  SET progress_source = 'work_tree',
      current_progress = COALESCE((
        SELECT CAST(ROUND(100.0 * SUM(CASE WHEN item.result = 'completed' THEN 1 ELSE 0 END)
                          / NULLIF(COUNT(*), 0)) AS INTEGER)
        FROM schedule_checkin_items item
        JOIN project_schedules schedule ON schedule.id = item.schedule_id
        WHERE schedule.project_id = projects.id
          AND schedule.status != 'cancelled'
          AND schedule.scheduled_date <= date('now', 'localtime')
      ), 0),
      updated_at = NEW.submitted_at
  WHERE id = (SELECT project_id FROM project_schedules WHERE id = NEW.schedule_id);

  DELETE FROM schedule_checkin_submission_requests WHERE id = NEW.id;
END;

CREATE TRIGGER checkin_schedule_status_recomputes_progress
AFTER UPDATE OF status ON project_schedules
WHEN (SELECT recurrence_tracking_mode FROM projects WHERE id = NEW.project_id) = 'checkin'
BEGIN
  UPDATE projects
  SET current_progress = COALESCE((
        SELECT CAST(ROUND(100.0 * SUM(CASE WHEN item.result = 'completed' THEN 1 ELSE 0 END)
                          / NULLIF(COUNT(*), 0)) AS INTEGER)
        FROM schedule_checkin_items item
        JOIN project_schedules schedule ON schedule.id = item.schedule_id
        WHERE schedule.project_id = NEW.project_id
          AND schedule.status != 'cancelled'
          AND schedule.scheduled_date <= date('now', 'localtime')
      ), 0),
      updated_at = NEW.updated_at
  WHERE id = NEW.project_id;
END;

PRAGMA user_version = 10;
