PRAGMA foreign_keys = ON;

CREATE TABLE planning_goals (
 id TEXT PRIMARY KEY NOT NULL, parent_id TEXT REFERENCES planning_goals(id),
 title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 500), description TEXT NOT NULL DEFAULT '',
 success_criteria TEXT NOT NULL DEFAULT '', planned_start TEXT, planned_end TEXT, hard_deadline TEXT,
 priority TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('low','normal','high')),
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','achieved','paused','archived')),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, CHECK(parent_id IS NULL OR parent_id <> id)
);
ALTER TABLE projects ADD COLUMN goal_id TEXT REFERENCES planning_goals(id) ON DELETE SET NULL;
ALTER TABLE work_nodes ADD COLUMN parent_id TEXT REFERENCES work_nodes(id) ON DELETE SET NULL;
ALTER TABLE work_nodes ADD COLUMN planned_start TEXT;
ALTER TABLE work_nodes ADD COLUMN planned_end TEXT;
ALTER TABLE work_nodes ADD COLUMN estimate_minutes INTEGER CHECK(estimate_minutes IS NULL OR estimate_minutes >= 0);
ALTER TABLE work_nodes ADD COLUMN acceptance_criteria TEXT NOT NULL DEFAULT '';

CREATE TABLE planning_commitments (
 id TEXT PRIMARY KEY NOT NULL, node_id TEXT NOT NULL REFERENCES work_nodes(id),
 week_start TEXT NOT NULL CHECK(strftime('%w',week_start) = '1'), planned_minutes INTEGER CHECK(planned_minutes IS NULL OR planned_minutes BETWEEN 0 AND 10080),
 status TEXT NOT NULL DEFAULT 'proposed' CHECK(status IN ('proposed','adopted','released')),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(node_id,week_start)
);
CREATE TABLE planning_budgets (
 week_start TEXT PRIMARY KEY NOT NULL CHECK(strftime('%w',week_start) = '1'), capacity_minutes INTEGER CHECK(capacity_minutes IS NULL OR capacity_minutes BETWEEN 0 AND 10080),
 note TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL
);
CREATE TABLE planning_constraints (
 id TEXT PRIMARY KEY NOT NULL, title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 500),
 day_of_week INTEGER NOT NULL CHECK(day_of_week BETWEEN 1 AND 7),
 start_minute INTEGER NOT NULL CHECK(start_minute BETWEEN 0 AND 1439), end_minute INTEGER NOT NULL CHECK(end_minute BETWEEN 1 AND 1440 AND end_minute > start_minute),
 start_date TEXT, end_date TEXT, status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE planning_evidence (
 id TEXT PRIMARY KEY NOT NULL, node_id TEXT NOT NULL REFERENCES work_nodes(id), schedule_id TEXT REFERENCES project_schedules(id),
 locator TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT 'manual',
 verification TEXT NOT NULL DEFAULT 'pending' CHECK(verification IN ('pending','accepted','rejected')), recorded_at TEXT NOT NULL,
 CHECK(length(trim(locator)) > 0 OR length(trim(note)) > 0)
);
CREATE TRIGGER planning_evidence_no_update BEFORE UPDATE ON planning_evidence BEGIN SELECT RAISE(ABORT,'evidence is append only'); END;
CREATE TRIGGER planning_evidence_no_delete BEFORE DELETE ON planning_evidence BEGIN SELECT RAISE(ABORT,'evidence is append only'); END;
CREATE TABLE planning_state (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1), master_id TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0,
 exchange_directory TEXT, last_exported_revision INTEGER NOT NULL DEFAULT -1
);
INSERT INTO planning_state(singleton,master_id) VALUES(1,lower(hex(randomblob(16))));
CREATE TABLE planning_receipts(package_id TEXT PRIMARY KEY, package_json TEXT NOT NULL, applied_revision INTEGER NOT NULL, applied_at TEXT NOT NULL);
CREATE INDEX idx_planning_goals_parent ON planning_goals(parent_id);
CREATE INDEX idx_work_nodes_parent ON work_nodes(parent_id);
CREATE INDEX idx_planning_commitments_week ON planning_commitments(week_start,status);
CREATE TRIGGER planning_container_validate_insert BEFORE INSERT ON work_nodes WHEN NEW.node_type='container' BEGIN
 SELECT CASE WHEN NEW.include_in_progress <> 0 THEN RAISE(ABORT,'container cannot count toward progress') END;
 SELECT CASE WHEN (SELECT p.recurrence_tracking_mode FROM projects p JOIN work_trees t ON t.project_id=p.id WHERE t.id=NEW.tree_id)='checkin' THEN RAISE(ABORT,'checkin projects do not support planning containers') END;
END;
CREATE TRIGGER planning_container_validate_update BEFORE UPDATE ON work_nodes WHEN NEW.node_type='container' BEGIN
 SELECT CASE WHEN NEW.include_in_progress <> 0 THEN RAISE(ABORT,'container cannot count toward progress') END;
 SELECT CASE WHEN (SELECT p.recurrence_tracking_mode FROM projects p JOIN work_trees t ON t.project_id=p.id WHERE t.id=NEW.tree_id)='checkin' THEN RAISE(ABORT,'checkin projects do not support planning containers') END;
END;
CREATE TRIGGER planning_node_kind_immutable BEFORE UPDATE OF node_type ON work_nodes
WHEN (OLD.node_type='container' AND NEW.node_type<>'container') OR (OLD.node_type<>'container' AND NEW.node_type='container')
BEGIN SELECT RAISE(ABORT,'container/action kind cannot be changed; create a new node instead'); END;
CREATE TRIGGER planning_node_children_preserved BEFORE UPDATE OF tree_id,node_type ON work_nodes
WHEN EXISTS(SELECT 1 FROM work_nodes child WHERE child.parent_id=OLD.id) AND (NEW.tree_id<>OLD.tree_id OR NEW.node_type<>'container')
BEGIN SELECT RAISE(ABORT,'container with children must remain in the same project'); END;
CREATE TRIGGER planning_container_delete_check BEFORE DELETE ON work_nodes
WHEN OLD.node_type='container' AND EXISTS(SELECT 1 FROM work_nodes child WHERE child.parent_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'move child nodes before removing their container'); END;
CREATE TRIGGER planning_schedule_no_container BEFORE INSERT ON project_schedules WHEN NEW.work_node_id IS NOT NULL BEGIN
 SELECT CASE WHEN (SELECT node_type FROM work_nodes WHERE id=NEW.work_node_id)='container' THEN RAISE(ABORT,'container cannot be scheduled') END;
END;
CREATE TRIGGER planning_commitment_no_container BEFORE INSERT ON planning_commitments BEGIN
 SELECT CASE WHEN (SELECT node_type FROM work_nodes WHERE id=NEW.node_id)='container' THEN RAISE(ABORT,'container cannot be committed') END;
END;
CREATE TRIGGER planning_commitment_update_no_container BEFORE UPDATE OF node_id ON planning_commitments BEGIN
 SELECT CASE WHEN (SELECT node_type FROM work_nodes WHERE id=NEW.node_id)='container' THEN RAISE(ABORT,'container cannot be committed') END;
END;
CREATE TRIGGER planning_goal_parent_insert BEFORE INSERT ON planning_goals WHEN NEW.parent_id IS NOT NULL BEGIN
 SELECT CASE WHEN EXISTS(WITH RECURSIVE ancestors(id) AS (SELECT NEW.parent_id UNION SELECT g.parent_id FROM planning_goals g JOIN ancestors a ON g.id=a.id WHERE g.parent_id IS NOT NULL) SELECT 1 FROM ancestors WHERE id=NEW.id) THEN RAISE(ABORT,'goal parent cycle') END;
END;
CREATE TRIGGER planning_goal_parent_update BEFORE UPDATE OF parent_id ON planning_goals WHEN NEW.parent_id IS NOT NULL BEGIN
 SELECT CASE WHEN EXISTS(WITH RECURSIVE ancestors(id) AS (SELECT NEW.parent_id UNION SELECT g.parent_id FROM planning_goals g JOIN ancestors a ON g.id=a.id WHERE g.parent_id IS NOT NULL) SELECT 1 FROM ancestors WHERE id=NEW.id) THEN RAISE(ABORT,'goal parent cycle') END;
END;
CREATE TRIGGER planning_node_parent_insert BEFORE INSERT ON work_nodes WHEN NEW.parent_id IS NOT NULL BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM work_nodes WHERE id=NEW.parent_id AND tree_id=NEW.tree_id AND node_type='container') THEN RAISE(ABORT,'parent must be a container in same project') END;
END;
CREATE TRIGGER planning_node_parent_update BEFORE UPDATE OF parent_id,tree_id ON work_nodes WHEN NEW.parent_id IS NOT NULL BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM work_nodes WHERE id=NEW.parent_id AND tree_id=NEW.tree_id AND node_type='container') THEN RAISE(ABORT,'parent must be a container in same project') END;
 SELECT CASE WHEN EXISTS(WITH RECURSIVE ancestors(id) AS (SELECT NEW.parent_id UNION SELECT n.parent_id FROM work_nodes n JOIN ancestors a ON n.id=a.id WHERE n.parent_id IS NOT NULL) SELECT 1 FROM ancestors WHERE id=NEW.id) THEN RAISE(ABORT,'node parent cycle') END;
END;

-- The legacy restore deletes and reinserts whole graphs, so it cannot preserve new planning data.
CREATE TRIGGER planning_guard_legacy_graph_restore BEFORE INSERT ON work_tree_restore_requests
WHEN EXISTS (
 SELECT 1 FROM work_nodes n WHERE n.tree_id=NEW.tree_id AND (
  n.node_type='container' OR n.parent_id IS NOT NULL OR n.planned_start IS NOT NULL
  OR n.planned_end IS NOT NULL OR n.estimate_minutes IS NOT NULL OR n.acceptance_criteria<>''
  OR EXISTS(SELECT 1 FROM planning_commitments c WHERE c.node_id=n.id)
  OR EXISTS(SELECT 1 FROM planning_evidence e WHERE e.node_id=n.id)
 )
) OR EXISTS (
 SELECT 1 FROM json_each(NEW.nodes_json) j WHERE
  COALESCE(json_extract(j.value,'$.nodeType'),json_extract(j.value,'$.node_type'),'task')='container'
  OR COALESCE(json_extract(j.value,'$.parentId'),json_extract(j.value,'$.parent_id')) IS NOT NULL
  OR COALESCE(json_extract(j.value,'$.plannedStart'),json_extract(j.value,'$.planned_start')) IS NOT NULL
  OR COALESCE(json_extract(j.value,'$.plannedEnd'),json_extract(j.value,'$.planned_end')) IS NOT NULL
  OR COALESCE(json_extract(j.value,'$.estimateMinutes'),json_extract(j.value,'$.estimate_minutes')) IS NOT NULL
  OR COALESCE(json_extract(j.value,'$.acceptanceCriteria'),json_extract(j.value,'$.acceptance_criteria'),'')<>''
  OR COALESCE(json_extract(j.value,'$.hasPlanningReferences'),0)<>0
)
BEGIN SELECT RAISE(ABORT,'该工作树已关联计划或执行证据，不能使用旧版整图撤销；请在计划页逐项修改。'); END;

CREATE TRIGGER planning_revision_planning_goals_insert AFTER INSERT ON planning_goals BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_planning_goals_update AFTER UPDATE ON planning_goals BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_planning_goals_delete AFTER DELETE ON planning_goals BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_projects_insert AFTER INSERT ON projects BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_projects_update AFTER UPDATE ON projects BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_projects_delete AFTER DELETE ON projects BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_work_trees_insert AFTER INSERT ON work_trees BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_work_trees_update AFTER UPDATE ON work_trees BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_work_trees_delete AFTER DELETE ON work_trees BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_work_nodes_insert AFTER INSERT ON work_nodes BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_work_nodes_update AFTER UPDATE ON work_nodes BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_work_nodes_delete AFTER DELETE ON work_nodes BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_work_edges_insert AFTER INSERT ON work_edges BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_work_edges_update AFTER UPDATE ON work_edges BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_work_edges_delete AFTER DELETE ON work_edges BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_project_schedules_insert AFTER INSERT ON project_schedules BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_project_schedules_update AFTER UPDATE ON project_schedules BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_project_schedules_delete AFTER DELETE ON project_schedules BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_schedule_checkin_items_insert AFTER INSERT ON schedule_checkin_items BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_schedule_checkin_items_update AFTER UPDATE ON schedule_checkin_items BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_schedule_checkin_items_delete AFTER DELETE ON schedule_checkin_items BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_project_folders_insert AFTER INSERT ON project_folders BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_project_folders_update AFTER UPDATE ON project_folders BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_project_folders_delete AFTER DELETE ON project_folders BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_project_folder_members_insert AFTER INSERT ON project_folder_members BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_project_folder_members_update AFTER UPDATE ON project_folder_members BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_project_folder_members_delete AFTER DELETE ON project_folder_members BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_project_folder_edges_insert AFTER INSERT ON project_folder_edges BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_project_folder_edges_update AFTER UPDATE ON project_folder_edges BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_project_folder_edges_delete AFTER DELETE ON project_folder_edges BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_planning_commitments_insert AFTER INSERT ON planning_commitments BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_planning_commitments_update AFTER UPDATE ON planning_commitments BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_planning_commitments_delete AFTER DELETE ON planning_commitments BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_planning_budgets_insert AFTER INSERT ON planning_budgets BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_planning_budgets_update AFTER UPDATE ON planning_budgets BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_planning_budgets_delete AFTER DELETE ON planning_budgets BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_planning_constraints_insert AFTER INSERT ON planning_constraints BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_planning_constraints_update AFTER UPDATE ON planning_constraints BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_planning_constraints_delete AFTER DELETE ON planning_constraints BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_revision_planning_evidence_insert AFTER INSERT ON planning_evidence BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER planning_schedule_targets_insert BEFORE INSERT ON project_schedules BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM json_each(NEW.target_node_ids) j JOIN work_nodes n ON n.id=j.value WHERE n.node_type='container') THEN RAISE(ABORT,'container cannot be scheduled') END;
END;
CREATE TRIGGER planning_schedule_targets_update BEFORE UPDATE OF target_node_ids,work_node_id ON project_schedules BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM json_each(NEW.target_node_ids) j JOIN work_nodes n ON n.id=j.value WHERE n.node_type='container') OR EXISTS(SELECT 1 FROM work_nodes n WHERE n.id=NEW.work_node_id AND n.node_type='container') THEN RAISE(ABORT,'container cannot be scheduled') END;
END;
-- Containers must not switch a legacy project to work-tree progress or rewrite schedule history.
DROP TRIGGER work_nodes_insert_progress;
CREATE TRIGGER work_nodes_insert_progress
AFTER INSERT ON work_nodes
WHEN (SELECT project.recurrence_tracking_mode
      FROM work_trees tree JOIN projects project ON project.id = tree.project_id
      WHERE tree.id = NEW.tree_id) = 'node' AND NEW.node_type != 'container'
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

DROP TRIGGER work_nodes_delete_progress;
CREATE TRIGGER work_nodes_delete_progress
AFTER DELETE ON work_nodes
WHEN (SELECT project.recurrence_tracking_mode
      FROM work_trees tree JOIN projects project ON project.id = tree.project_id
      WHERE tree.id = OLD.tree_id) = 'node' AND OLD.node_type != 'container'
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
      WHERE tree.id = NEW.tree_id) = 'node' AND NEW.node_type != 'container'
BEGIN
  UPDATE project_schedules
  SET actual_node_statuses = COALESCE((
        SELECT json_group_object(node.id, node.status)
        FROM work_nodes node WHERE node.tree_id = NEW.tree_id AND node.node_type != 'container'
      ), '{}'),
      actual_node_ids = COALESCE((
        SELECT json_group_array(node.id)
        FROM work_nodes node
        WHERE node.tree_id = NEW.tree_id AND node.status = 'completed' AND node.node_type != 'container'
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

DROP TRIGGER work_nodes_update_progress;
CREATE TRIGGER work_nodes_update_progress
AFTER UPDATE OF status, weight, include_in_progress ON work_nodes
WHEN (SELECT project.recurrence_tracking_mode
      FROM work_trees tree JOIN projects project ON project.id = tree.project_id
      WHERE tree.id = NEW.tree_id) = 'node' AND NEW.node_type != 'container'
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

PRAGMA user_version = 11;
