-- Materialize new recurring dates as before, without touching an unchanged projection.
-- Existing migrations and existing schedules/check-in results remain untouched.
DROP TRIGGER recurring_schedule_generation_apply;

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
    AND id IN (SELECT json_extract(value, '$.projectId') FROM json_each(NEW.occurrences_json))
    AND (progress_source IS NOT 'work_tree' OR current_progress IS NOT COALESCE((
      SELECT CAST(ROUND(100.0 * SUM(CASE WHEN item.result = 'completed' THEN 1 ELSE 0 END)
                        / NULLIF(COUNT(*), 0)) AS INTEGER)
      FROM schedule_checkin_items item
      JOIN project_schedules schedule ON schedule.id = item.schedule_id
      WHERE schedule.project_id = projects.id
        AND schedule.status != 'cancelled'
        AND schedule.scheduled_date <= date('now', 'localtime')
    ), 0));

  DELETE FROM recurring_schedule_generation_requests WHERE id = NEW.id;
END;

PRAGMA user_version = 12;
